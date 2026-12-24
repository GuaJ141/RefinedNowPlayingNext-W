import {
	AUDIO_QUALITY_TYPES,
	appendRegisterCall,
	getCurrentAudioQuality,
	getIsPlayingFromPlayStateEvent,
	getCurrentPlayMode,
	getNativeQualityLabel,
	resolveAvailableAudioQualities,
	getCurrentAudioQualityCode,
	getHostVipInfo,
	isQualityTierLocked,
	setAudioQuality as switchAudioQuality,
	getFavoriteButton,
	getNCMStore,
	getPausedPlayerButton,
	getPlayerButton,
	getPlayModeButton,
	getPlaylistButton,
	getPlayingPlayerButton,
	getPlayingSong,
	getPlayingSongId,
	getTransportButton,
	isCurrentSongLiked,
	isPlayerButtonPlaying,
	isPlayerPlaying,
	jumpToAdjacentTrack,
	PLAY_MODES,
	removeRegisterCall,
} from './ncm-compat.js';
import { createPortal } from 'react-dom';
import { showContextMenu } from './context-menu.js';
import { ProgressbarPreview } from './progressbar-preview.js';
import { useRnpLyricPageOpen } from './rnp-page-state.js';
import { V3Slider } from './v3-slider.js';

const useEffect = React.useEffect;
const useMemo = React.useMemo;
const useRef = React.useRef;
const useState = React.useState;

const hasLegacyAdapter = () => (
	typeof legacyNativeCmder !== 'undefined'
	&& typeof legacyNativeCmder?._envAdapter?.callAdapter === 'function'
);

const hasChannelCall = () => (
	typeof channel !== 'undefined'
	&& typeof channel.call === 'function'
);

const normalizeNumber = (value) => {
	const numericValue = Number(value);
	return Number.isFinite(numericValue) ? numericValue : 0;
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const normalizeVolumeValue = (value) => {
	const numericValue = Number(value);
	if (!Number.isFinite(numericValue)) {
		return null;
	}
	if (numericValue >= 0 && numericValue <= 1) {
		return numericValue;
	}
	if (numericValue > 1 && numericValue <= 100) {
		return numericValue / 100;
	}
	return null;
};

const formatTime = (value) => {
	const totalSeconds = Math.max(0, Math.floor(normalizeNumber(value)));
	const hours = Math.floor(totalSeconds / 3600);
	const minutes = Math.floor((totalSeconds % 3600) / 60);
	const seconds = totalSeconds % 60;

	if (hours > 0) {
		return `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
	}

	return `${minutes}:${String(seconds).padStart(2, '0')}`;
};

const getDurationFromPlayingSong = () => {
	const playingSong = getPlayingSong();
	const durationCandidates = [
		playingSong?.duration,
		playingSong?.dt,
		playingSong?.resourceDuration,
		playingSong?.curTrack?.duration,
		playingSong?.curTrack?.dt,
		playingSong?.data?.duration,
		playingSong?.data?.dt,
	];

	for (const candidate of durationCandidates) {
		const numericValue = normalizeNumber(candidate);
		if (numericValue <= 0) {
			continue;
		}

		return numericValue > 1000 ? numericValue / 1000 : numericValue;
	}

	return 0;
};

const getCurrentProgressFromPlayer = () => {
	const playingSong = getPlayingSong();
	const progressCandidates = [
		playingSong?.progress,
		playingSong?.playProgress,
		playingSong?.currentTime,
		playingSong?.time,
		playingSong?.curTrack?.progress,
		playingSong?.data?.progress,
	];

	for (const candidate of progressCandidates) {
		const numericValue = normalizeNumber(candidate);
		if (numericValue > 0) {
			return numericValue > 1000 ? numericValue / 1000 : numericValue;
		}
	}

	return 0;
};

const getCurrentVolumeFromPlayer = () => {
	// NCM v3 keeps the live volume in the redux store (state.playing.playingVolume).
	// This is the source NCM's own UI reads from, so prefer it over localStorage.
	try {
		const ncmState = getNCMStore()?.getState?.();
		const storeVolume = normalizeVolumeValue(ncmState?.playing?.playingVolume);
		if (storeVolume !== null) {
			return storeVolume;
		}
	} catch (error) {
		console.debug('Failed to read NCM store volume', error);
	}

	// Legacy fallback for older NCM versions that persisted volume in localStorage.
	try {
		const playerSettings = JSON.parse(localStorage.getItem('NM_SETTING_PLAYER') || '{}');
		const volume = [
			playerSettings?.volume,
			playerSettings?.vol,
			playerSettings?.volumeValue,
		].map(normalizeVolumeValue).find((candidate) => candidate !== null);
		if (volume !== undefined) {
			return volume;
		}
	} catch (error) {
		console.debug('Failed to read NM_SETTING_PLAYER.volume', error);
	}

	return null;
};

const getInitialVolume = () => {
	const volume = getCurrentVolumeFromPlayer();
	if (volume !== null) {
		return volume;
	}

	return 0.5;
};

const getVolumeFromEventArgs = (...args) => {
	for (const arg of [...args].reverse()) {
		const directVolume = normalizeVolumeValue(arg);
		if (directVolume !== null) {
			return directVolume;
		}

		if (arg && typeof arg === 'object') {
			const nestedVolume = [
				arg.volume,
				arg.vol,
				arg.value,
				arg.currentVolume,
			].map(normalizeVolumeValue).find((candidate) => candidate !== null);
			if (nestedVolume !== undefined) {
				return nestedVolume;
			}
		}
	}

	return null;
};

const genAudioPlayerCommand = (audioId, command) => {
	return `${audioId}|${command}|${Math.random().toString(36).slice(2, 8)}`;
};

const seekToProgress = (songId, progress) => {
	const normalizedSongId = String(songId || getPlayingSongId() || '').trim();
	if (!normalizedSongId) {
		return;
	}

	const normalizedProgress = Math.max(0, normalizeNumber(progress));
	if (hasLegacyAdapter()) {
		legacyNativeCmder._envAdapter.callAdapter('audioplayer.seek', () => {}, [
			normalizedSongId,
			genAudioPlayerCommand(normalizedSongId, 'seek'),
			normalizedProgress,
		]);
		return;
	}

	if (hasChannelCall()) {
		channel.call('audioplayer.seek', () => {}, [
			normalizedSongId,
			genAudioPlayerCommand(normalizedSongId, 'seek'),
			normalizedProgress,
		]);
	}
};

const setPlayerVolume = (volume, { syncStore = true } = {}) => {
	const normalizedVolume = clamp(normalizeNumber(volume), 0, 1);
	// Keep NCM's redux store (state.playing.playingVolume) in sync so the volume
	// UI reads stay consistent. The store is the volume source NCM's own UI uses.
	// 注意：dispatch 会通知网易云全局所有订阅者，拖动中频繁触发会导致全局 UI 反复刷新，
	// 因此拖动过程只走原生 IPC（实时出声），松手时才同步一次 redux store。
	if (syncStore) {
		try {
			getNCMStore()?.dispatch?.({ type: 'playing/setVolume', payload: { volume: normalizedVolume } });
		} catch (error) {
			console.debug('Failed to dispatch NCM setVolume', error);
		}
	}

	if (hasLegacyAdapter()) {
		legacyNativeCmder._envAdapter.callAdapter('audioplayer.setVolume', () => {}, ['', '', normalizedVolume]);
		return;
	}

	if (hasChannelCall()) {
		channel.call('audioplayer.setVolume', () => {}, ['', '', normalizedVolume]);
	}
};

const clickButton = (target) => {
	if (typeof target?.click !== 'function') {
		return false;
	}

	const eventInit = {
		bubbles: true,
		cancelable: true,
		view: window,
		button: 0,
	};
	const dispatchPointerEvent = (type, buttons) => {
		const EventConstructor = typeof PointerEvent === 'function' ? PointerEvent : MouseEvent;
		target.dispatchEvent(new EventConstructor(type, { ...eventInit, buttons, pointerType: 'mouse' }));
	};
	const dispatchMouseEvent = (type, buttons) => {
		target.dispatchEvent(new MouseEvent(type, { ...eventInit, buttons }));
	};

	dispatchPointerEvent('pointerdown', 1);
	dispatchMouseEvent('mousedown', 1);
	dispatchPointerEvent('pointerup', 0);
	dispatchMouseEvent('mouseup', 0);
	target.click();
	return Boolean(target);
};

const clickTransportButton = (action) => clickButton(getTransportButton(action));

const pausePlayback = () => {
	const playerButton = getPlayerButton();
	if (playerButton) {
		if (!isPlayerButtonPlaying(playerButton)) {
			return false;
		}

		return clickButton(getPlayingPlayerButton() || playerButton);
	}

	return clickTransportButton('play');
};

const resumePlayback = () => {
	const playerButton = getPlayerButton();
	if (playerButton) {
		if (isPlayerButtonPlaying(playerButton)) {
			return false;
		}

		return clickButton(getPausedPlayerButton() || playerButton);
	}

	return clickTransportButton('play');
};

const playPreviousSong = () => {
	return jumpToAdjacentTrack(-1) || clickTransportButton('previous');
};

const playNextSong = () => {
	return jumpToAdjacentTrack(1) || clickTransportButton('next');
};

const PlayIcon = () => (
	<svg viewBox="0 0 38 38" aria-hidden="true">
		<path
			d="M7.5776,36C5.619,36 4.1567,34.6943 4,32.5008L4,5.4992C4.1567,3.3057 5.619,2 7.5776,2C8.5438,2 9.2227,2.2873 10.3195,2.8618L35.1536,15.5269C36.9293,16.4409 38,17.3287 38,19C38,20.6713 36.9293,21.5591 35.1536,22.4731L10.3195,35.1382C9.2227,35.7127 8.5438,36 7.5776,36Z"
			fill="currentColor"
		/>
	</svg>
);

const PauseIcon = () => (
	<svg viewBox="0 0 38 38" aria-hidden="true">
		<path
			d="M8.7384,36C6.3594,36 5,34.5857 5,32.4261L5,5.593C5,3.4143 6.3594,2 8.7384,2L12.911,2C15.2711,2 16.6305,3.4143 16.6305,5.593L16.6305,32.4261C16.6305,34.6048 15.2711,36 12.911,36L8.7384,36ZM25.089,36C22.7289,36 21.3695,34.6048 21.3695,32.4261L21.3695,5.593C21.3695,3.4143 22.7289,2 25.089,2L29.2616,2C31.6406,2 33,3.4143 33,5.593L33,32.4261C33,34.5857 31.6406,36 29.2616,36L25.089,36Z"
			fill="currentColor"
		/>
	</svg>
);

const PrevIcon = () => (
	<svg viewBox="0 0 134 134" aria-hidden="true">
		<path
			d="M72 60.0717C68.062 62.3453 66.0931 63.4821 65.4323 64.9662C64.8559 66.2608 64.8559 67.7391 65.4323 69.0336C66.0931 70.5177 68.062 71.6545 72 73.9281L93 86.0525C96.938 88.326 98.9069 89.4628 100.523 89.293C101.932 89.1449 103.212 88.4057 104.045 87.2593C105 85.945 105 83.6714 105 79.1243V54.8755C105 50.3284 105 48.0548 104.045 46.7405C103.212 45.5941 101.932 44.8549 100.523 44.7068C98.9069 44.537 96.938 45.6738 93 47.9473L72 60.0717Z"
			fill="currentColor"
			className="rewind-right-arrow"
		/>
		<path
			d="M72 60.0717C68.062 62.3453 66.0931 63.4821 65.4323 64.9662C64.8559 66.2608 64.8559 67.7391 65.4323 69.0336C66.0931 70.5177 68.062 71.6545 72 73.9281L93 86.0525C96.938 88.326 98.9069 89.4628 100.523 89.293C101.932 89.1449 103.212 88.4057 104.045 87.2593C105 85.945 105 83.6714 105 79.1243V54.8755C105 50.3284 105 48.0548 104.045 46.7405C103.212 45.5941 101.932 44.8549 100.523 44.7068C98.9069 44.537 96.938 45.6738 93 47.9473L72 60.0717Z"
			fill="currentColor"
			className="rewind-right-standby"
		/>
		<path
			d="M32 60.0717C28.062 62.3453 26.0931 63.4821 25.4323 64.9662C24.8559 66.2608 24.8559 67.7391 25.4323 69.0336C26.0931 70.5177 28.062 71.6545 32 73.9281L53 86.0525C56.938 88.326 58.9069 89.4628 60.5226 89.293C61.9319 89.1449 63.2122 88.4057 64.0451 87.2593C65 85.945 65 83.6714 65 79.1243V54.8755C65 50.3284 65 48.0548 64.0451 46.7405C63.2122 45.5941 61.9319 44.8549 60.5226 44.7068C58.9069 44.537 56.938 45.6738 53 47.9473L32 60.0717Z"
			fill="currentColor"
			className="rewind-left-arrow"
		/>
	</svg>
);

const NextIcon = () => (
	<svg viewBox="0 0 134 134" aria-hidden="true">
		<path
			d="M62 60.0717C65.938 62.3453 67.9069 63.4821 68.5677 64.9662C69.1441 66.2608 69.1441 67.7391 68.5677 69.0336C67.9069 70.5177 65.938 71.6545 62 73.9281L41 86.0525C37.062 88.326 35.0931 89.4628 33.4774 89.293C32.0681 89.1449 30.7878 88.4057 29.9549 87.2593C29 85.945 29 83.6714 29 79.1243V54.8755C29 50.3284 29 48.0548 29.9549 46.7405C30.7878 45.5941 32.0681 44.8549 33.4774 44.7068C35.0931 44.537 37.062 45.6738 41 47.9473L62 60.0717Z"
			fill="currentColor"
			className="forward-left-arrow"
		/>
		<path
			d="M62 60.0717C65.938 62.3453 67.9069 63.4821 68.5677 64.9662C69.1441 66.2608 69.1441 67.7391 68.5677 69.0336C67.9069 70.5177 65.938 71.6545 62 73.9281L41 86.0525C37.062 88.326 35.0931 89.4628 33.4774 89.293C32.0681 89.1449 30.7878 88.4057 29.9549 87.2593C29 85.945 29 83.6714 29 79.1243V54.8755C29 50.3284 29 48.0548 29.9549 46.7405C30.7878 45.5941 32.0681 44.8549 33.4774 44.7068C35.0931 44.537 37.062 45.6738 41 47.9473L62 60.0717Z"
			fill="currentColor"
			className="forward-left-standby"
		/>
		<path
			d="M102 60.0717C105.938 62.3453 107.907 63.4821 108.568 64.9662C109.144 66.2608 109.144 67.7391 108.568 69.0336C107.907 70.5177 105.938 71.6545 102 73.9281L81 86.0525C77.062 88.326 75.0931 89.4628 73.4774 89.293C72.0681 89.1449 70.7878 88.4057 69.9549 87.2593C69 85.945 69 83.6714 69 79.1243V54.8755C69 50.3284 69 48.0548 69.9549 46.7405C70.7878 45.5941 72.0681 44.8549 73.4774 44.7068C75.0931 44.537 77.062 45.6738 81 47.9473L102 60.0717Z"
			fill="currentColor"
			className="forward-right-arrow"
		/>
	</svg>
);

const FavoriteHeartIcon = (props) => (
	<svg viewBox="0 0 28 28" aria-hidden="true">
		{props.active ? (
			<path
				d="M14 23.35L12.55 22.03C7.4 17.36 4 14.27 4 10.5C4 7.41 6.42 5 9.5 5C11.24 5 12.91 5.81 14 7.08C15.09 5.81 16.76 5 18.5 5C21.58 5 24 7.41 24 10.5C24 14.27 20.6 17.36 15.45 22.03L14 23.35Z"
				fill="currentColor"
			/>
		) : (
			<path
				d="M14.1 20.55L14 20.65L13.89 20.55C9.14 16.24 6 13.39 6 10.5C6 8.5 7.5 7 9.5 7C11.04 7 12.54 8 13.07 9.36H14.93C15.46 8 16.96 7 18.5 7C20.5 7 22 8.5 22 10.5C22 13.39 18.86 16.24 14.1 20.55ZM18.5 5C16.76 5 15.09 5.81 14 7.08C12.91 5.81 11.24 5 9.5 5C6.42 5 4 7.41 4 10.5C4 14.27 7.4 17.36 12.55 22.03L14 23.35L15.45 22.03C20.6 17.36 24 14.27 24 10.5C24 7.41 21.58 5 18.5 5Z"
				fill="currentColor"
			/>
		)}
	</svg>
);

const PlaybackOrderIcon = () => (
	<svg viewBox="0 0 28 28" aria-hidden="true">
		<path d="M12.9131 6.98191C12.9131 7.50151 12.4956 7.90971 11.9761 7.90971H5.23139C4.72119 7.90971 4.31299 7.50151 4.31299 6.98191C4.31299 6.47171 4.72119 6.06351 5.23139 6.06351H11.9761C12.4956 6.06351 12.9131 6.47171 12.9131 6.98191Z" fill="currentColor" />
		<path d="M12.9131 11.8433C12.9131 12.3535 12.4956 12.7617 11.9761 12.7617H5.23139C4.72119 12.7617 4.31299 12.3535 4.31299 11.8433C4.31299 11.3237 4.72119 10.9155 5.23139 10.9155H11.9761C12.4956 10.9155 12.9131 11.3237 12.9131 11.8433Z" fill="currentColor" />
		<path d="M23.9131 16.7046C23.9131 17.2148 23.4956 17.623 22.9761 17.623H5.28419C4.77389 17.623 4.36569 17.2148 4.36569 16.7046C4.36569 16.1851 4.77389 15.7769 5.28419 15.7769H22.9761C23.4956 15.7769 23.9131 16.1851 23.9131 16.7046Z" fill="currentColor" />
		<path d="M23.9131 21.5566C23.9131 22.0762 23.4956 22.4844 22.9761 22.4844H5.28419C4.77389 22.4844 4.36569 22.0762 4.36569 21.5566C4.36569 21.0464 4.77389 20.6382 5.28419 20.6382H22.9761C23.4956 20.6382 23.9131 21.0464 23.9131 21.5566Z" fill="currentColor" />
		<path d="M21.6718 6.82825C21.3008 6.45725 20.6993 6.45725 20.3283 6.82825C19.9573 7.19925 19.9573 7.80076 20.3283 8.17175L20.7065 8.55H16C15.4754 8.55 15.05 8.97533 15.05 9.5C15.05 10.0247 15.4754 10.45 16 10.45H20.7065L20.3283 10.8283C19.9573 11.1992 19.9573 11.8008 20.3283 12.1718C20.6993 12.5428 21.3008 12.5428 21.6718 12.1718L23.6718 10.1718C24.0428 9.80076 24.0428 9.19925 23.6718 8.82825L21.6718 6.82825Z" fill="currentColor" />
	</svg>
);

const PlaybackRepeatIcon = () => (
	<svg viewBox="0 0 28 28" aria-hidden="true">
		<path
			d="M6 13.4599L6 12.8189C6 10.5144 7.6993 9.0957 10.2777 9.0957L15.5602 9.0957L15.5602 7.821C15.5602 7.3313 15.8927 7 16.4098 7C16.6315 7 16.8605 7.0864 17.023 7.2233L19.9339 9.5926C20.3403 9.9311 20.3477 10.4856 19.9339 10.8169L17.023 13.1718C16.8605 13.3086 16.6315 13.3951 16.4098 13.3951C15.8927 13.3951 15.5602 13.071 15.5602 12.5741L15.5602 11.2634L10.1373 11.2634C8.9774 11.2634 8.2534 11.9331 8.2534 12.9918L8.2534 13.4599C8.2534 14.072 7.751 14.5617 7.123 14.5617C6.5024 14.5617 6 14.072 6 13.4599ZM13.4398 15.4331L13.4398 16.7366L18.8627 16.7366C20.0226 16.7366 20.7466 16.0597 20.7466 15.001L20.7466 14.5329C20.7466 13.9208 21.249 13.4311 21.8696 13.4311C22.4976 13.4311 23 13.9208 23 14.5329L23 15.1739C23 17.4784 21.3007 18.9043 18.7223 18.9043L13.4398 18.9043L13.4398 20.179C13.4398 20.6759 13.1073 21 12.5902 21C12.3685 21 12.1395 20.9208 11.977 20.784L9.0661 18.4146C8.6523 18.0689 8.6597 17.5216 9.0661 17.1903L11.977 14.8282C12.1395 14.6914 12.3685 14.6121 12.5902 14.6121C13.1073 14.6121 13.4398 14.9362 13.4398 15.4331Z"
			fill="currentColor"
		/>
	</svg>
);

const PlaybackOneIcon = () => (
	<svg viewBox="0 0 28 28" aria-hidden="true">
		<path
			d="M13.5 15.5v1.4h5.6c1.1 0 1.9-.7 1.9-1.8v-.5c0-.6.5-1 1-1 .6 0 1 .5 1 1v.6c0 2.3-1.7 3.7-4.1 3.7h-5.4v1.4c0 .5-.3.8-.8.8-.2 0-.4-.1-.6-.2l-2.9-2.3c-.4-.3-.4-.9 0-1.2l2.9-2.3c.2-.1.4-.2.6-.2.4-.2.8.1.8.6zM6 13.5v-.6c0-2.3 1.7-3.7 4.1-3.7h3.8V7.9c0-.5.3-.8.8-.8.2 0 .4.1.6.2l2.9 2.3c.4.3.4.9 0 1.2l-2.9 2.3c-.2.1-.4.2-.6.2-.5 0-.8-.3-.8-.8v-1.4h-4c-1.1 0-1.9.7-1.9 1.8v.5c0 .6-.5 1-1 1-.5.1-1-.4-1-.9zM22 12.4c-.5 0-.9-.3-.9-.9V8.7h0l-.6.5c-.2.1-.3.2-.5.2-.4 0-.6-.3-.6-.6 0-.3.1-.4.4-.6l.9-.7C21 7.1 21.3 7 21.8 7c.6 0 1.1.4 1.1 1v3.5c0 .6-.4.9-.9.9z"
			fill="currentColor"
		/>
	</svg>
);

const PlaybackRandomIcon = () => (
	<svg viewBox="0 0 28 28" aria-hidden="true">
		<path
			d="M5 17.9924C5 17.445 5.4596 17.0096 6.029 17.0096L7.6479 17.0096C8.5259 17.0096 9.0198 16.825 9.5823 16.1852L11.0777 14.4901L9.5823 12.7884C9.0198 12.1553 8.5259 11.9706 7.6479 11.9706L6.029 11.9706C5.4596 11.9706 5 11.5287 5 10.9878C5 10.4404 5.4596 9.9985 6.029 9.9985L7.7027 9.9985C9.0198 9.9985 10.0556 10.3415 10.968 11.3638L12.4017 12.9929L13.8422 11.3638C14.7409 10.348 15.7698 9.9985 17.1075 9.9985L18.6578 9.9985L18.6578 8.7585C18.6578 8.3034 18.9665 8 19.4466 8C19.6524 8 19.8582 8.0791 20.016 8.2045L22.7119 10.3744C23.096 10.6844 23.096 11.1857 22.7119 11.4957L20.016 13.6525C19.8582 13.7844 19.6524 13.8569 19.4466 13.8569C18.9665 13.8569 18.6578 13.5601 18.6578 13.105L18.6578 11.9706L17.1692 11.9706C16.2774 11.9706 15.7904 12.1553 15.2348 12.7884L13.7325 14.4901L15.2348 16.1852C15.7904 16.8184 16.2774 17.0096 17.1692 17.0096L18.6578 17.0096L18.6578 15.9016C18.6578 15.4465 18.9665 15.1431 19.4466 15.1431C19.6524 15.1431 19.8582 15.2222 20.016 15.3475L22.7119 17.5175C23.096 17.8275 23.096 18.3288 22.7119 18.6388L20.016 20.7955C19.8582 20.9209 19.6524 21 19.4466 21C18.9665 21 18.6578 20.7032 18.6578 20.2481L18.6578 18.9817L17.1075 18.9817C15.7698 18.9817 14.7409 18.6322 13.8422 17.6164L12.4017 15.9873L10.968 17.6164C10.0556 18.6388 9.0198 18.9751 7.7027 18.9751L6.029 18.9751C5.4596 18.9751 5 18.5398 5 17.9924Z"
			fill="currentColor"
		/>
	</svg>
);

const PlaybackAIIcon = () => (
	<svg viewBox="0 0 28 28" aria-hidden="true">
		<path
			d="M13.3006 7.47411C12.8444 7.00894 12.3002 6.63908 11.6998 6.38604C11.0994 6.13299 10.4547 6.00181 9.80316 6.00011C9.15161 5.99841 8.50622 6.12622 7.9045 6.37613C7.30278 6.62603 6.75674 6.99304 6.29809 7.45582C5.61039 8.15502 5.14225 9.04013 4.95136 10.0021C4.76047 10.9641 4.85517 11.9609 5.22378 12.8697C5.29007 12.8617 5.35864 12.8571 5.42836 12.8571H8.06614L9.56561 9.32902C9.69763 9.01853 9.91834 8.7539 10.2001 8.56827C10.4818 8.38265 10.8121 8.28429 11.1495 8.28551C11.4868 8.28673 11.8164 8.38748 12.0968 8.57513C12.3771 8.76279 12.5959 9.02901 12.7257 9.34044L14.3063 13.1337L15.4035 11.3771C15.5453 11.1504 15.7381 10.96 15.9667 10.8211C16.1952 10.6823 16.453 10.5988 16.7195 10.5773C16.986 10.5559 17.2539 10.5971 17.5017 10.6977C17.7494 10.7982 17.9702 10.9554 18.1464 11.1565L19.6367 12.8571H22.5717C22.6505 12.8571 22.7271 12.8628 22.8026 12.8731C23.1546 11.965 23.2364 10.9745 23.0381 10.0209C22.8397 9.06742 22.3698 8.19164 21.6848 7.49925C21.2281 7.03319 20.6833 6.66262 20.082 6.40911C19.4808 6.15561 18.8351 6.02424 18.1826 6.02264C17.5301 6.02105 16.8838 6.14926 16.2813 6.39982C15.6788 6.65038 15.1321 7.01828 14.6732 7.48211L13.992 8.17127L13.3006 7.47411Z"
			fill="currentColor"
		/>
		<path
			d="M13.4903 21.7751L8.05586 16.2858H9.19989C9.53614 16.2857 9.86494 16.1867 10.1454 16.0012C10.4258 15.8157 10.6455 15.5518 10.7771 15.2423L11.1268 14.4194L12.4183 17.5167C12.5393 17.8069 12.7379 18.0582 12.9922 18.2431C13.2465 18.428 13.5468 18.5395 13.8602 18.5652C14.1736 18.5909 14.488 18.5299 14.7691 18.3889C15.0501 18.248 15.287 18.0324 15.4538 17.7658L17.0881 15.152L17.5681 15.7006C17.7289 15.8843 17.9272 16.0316 18.1495 16.1325C18.3718 16.2334 18.6131 16.2857 18.8573 16.2858H20.0048L14.5669 21.7751C14.4965 21.8463 14.4127 21.9029 14.3203 21.9415C14.2279 21.9801 14.1287 22 14.0286 22C13.9284 22 13.8293 21.9801 13.7369 21.9415C13.6445 21.9029 13.5607 21.8463 13.4903 21.7751Z"
			fill="currentColor"
		/>
	</svg>
);

const PlaylistIcon = () => (
	<svg viewBox="0 0 28 28" aria-hidden="true">
		<path
			d="M6.25 8.2C6.25 7.7582 6.6082 7.4 7.05 7.4H18.95C19.3918 7.4 19.75 7.7582 19.75 8.2C19.75 8.6418 19.3918 9 18.95 9H7.05C6.6082 9 6.25 8.6418 6.25 8.2ZM6.25 14C6.25 13.5582 6.6082 13.2 7.05 13.2H18.95C19.3918 13.2 19.75 13.5582 19.75 14C19.75 14.4418 19.3918 14.8 18.95 14.8H7.05C6.6082 14.8 6.25 14.4418 6.25 14ZM6.25 19.8C6.25 19.3582 6.6082 19 7.05 19H14.95C15.3918 19 15.75 19.3582 15.75 19.8C15.75 20.2418 15.3918 20.6 14.95 20.6H7.05C6.6082 20.6 6.25 20.2418 6.25 19.8ZM21.1 17.0899C20.7548 16.8601 20.3 17.1076 20.3 17.5222V22.4778C20.3 22.8924 20.7548 23.1399 21.1 22.9101L24.8167 20.4323C25.1252 20.2266 25.1252 19.7734 24.8167 19.5677L21.1 17.0899Z"
			fill="currentColor"
		/>
	</svg>
);

const getPlaybackModeLabel = (playMode) => {
	switch (playMode) {
		case PLAY_MODES.ORDER:
			return 'Order';
		case PLAY_MODES.REPEAT:
			return 'Repeat';
		case PLAY_MODES.AI:
			return 'AI';
		case PLAY_MODES.ONE:
			return 'Repeat one';
		case PLAY_MODES.RANDOM:
			return 'Shuffle';
		default:
			return 'Playback mode';
	}
};


// 音质标签：图标沿用网易云海浪 Logo，文字采用网易云原文表述
const AUDIO_QUALITY_WAVE_PATH = 'M16.1838 6C17.4176 6 18.1597 7.44851 18.7119 8.98359L18.7656 9.13482L18.8181 9.28631L18.8696 9.43778C19.0393 9.94235 19.1919 10.4418 19.3379 10.8882C19.6733 9.49163 19.4974 9.19176 19.8567 9.19176C19.9903 9.19176 20.1256 9.28262 20.1256 9.44819C20.1256 9.5152 20.0165 10.2254 19.8647 10.937L19.8367 11.0663L19.8078 11.1947C19.759 11.4076 19.7071 11.6135 19.6538 11.7945C21.1981 15.8408 22.3448 10.5111 22.4743 9.42163C22.4933 9.26453 22.6116 9.19176 22.7312 9.19176C22.8909 9.19176 23.0219 9.31208 22.9969 9.49314C22.7204 11.255 22.2952 14 20.5468 14C19.582 14 19.0396 13.245 18.6112 12.3798C18.3137 11.7953 18.0608 11.1006 17.8281 10.4019L17.7726 10.2342C17.7542 10.1784 17.736 10.1225 17.7178 10.0667L17.6637 9.89971C17.1342 8.26093 16.6851 6.74258 15.9967 6.74258C15.6603 6.74258 15.4108 7.09385 15.3936 7.09385C15.3618 7.09385 15.3369 6.95073 15.0227 6.55859C15.3217 6.21716 15.7338 6 16.1838 6ZM10.4581 6.0043C13.2111 6.0043 13.456 13.2682 15.0141 13.2682C15.197 13.2682 15.3942 13.1573 15.6097 12.9062C15.729 13.1082 15.8513 13.2877 15.9779 13.4456C15.6669 13.8006 15.2799 13.9997 14.7953 13.9997C13.0544 13.9995 12.3064 11.0842 11.6626 9.11601C11.511 9.74737 11.4323 10.3188 11.4015 10.5753C11.3824 10.7383 11.2629 10.8126 11.1425 10.8126C11.0091 10.8126 10.8745 10.7212 10.8745 10.5581C10.8745 10.546 10.8752 10.5334 10.8768 10.5205C10.9659 9.8735 11.1456 8.89326 11.3468 8.20982C11.079 7.50821 10.7445 6.74138 10.2518 6.74138C9.25694 6.74138 8.68725 9.24149 8.52704 10.5753C8.50792 10.7383 8.38843 10.8126 8.26806 10.8126C8.13458 10.8126 8 10.7212 8 10.5581C8 10.546 8.00075 10.5334 8.0023 10.5205C8.02539 10.353 8.05014 10.1824 8.07704 10.0104L8.10064 9.86273C8.10466 9.83807 8.10874 9.81339 8.11286 9.78869L8.13817 9.64039C8.45345 7.83491 9.0412 6.0043 10.4581 6.0043ZM13.3146 6.00033C13.809 6.00033 14.3394 6.2576 14.7966 6.86121C14.8221 6.89052 15.0784 7.28879 15.1593 7.42686C15.4387 7.93316 15.6821 8.55194 15.9066 9.19532L15.9647 9.36366C16.6095 11.2484 17.1067 13.277 17.8811 13.277C18.0647 13.277 18.2638 13.163 18.4842 12.9061C18.6035 13.1082 18.7258 13.2876 18.8523 13.4455C18.5421 13.7999 18.1553 13.9997 17.6698 13.9997C14.9332 13.9993 14.6358 6.73978 13.1281 6.73978C12.7879 6.73978 12.5364 7.09388 12.5191 7.09388C12.4873 7.09388 12.4624 6.95077 12.1482 6.55866C12.4553 6.20796 12.8704 6.00033 13.3146 6.00033Z';
const AUDIO_QUALITY_WAVE_ICON = `<svg viewBox="7 5 17 10" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path fill="currentColor" d="${AUDIO_QUALITY_WAVE_PATH}"/></svg>`;

const AUDIO_QUALITY_ICON_MAP = {
	[AUDIO_QUALITY_TYPES.LOSSLESS]: {
		label: '无损',
	},
	[AUDIO_QUALITY_TYPES.HIRES]: {
		label: '高解析度无损',
	},
	[AUDIO_QUALITY_TYPES.DOLBY_ATMOS]: {
		label: '杜比全景声',
	},
};

// 音质档位代号 → 网易云原文表述（与客户端枚举一致）
const AUDIO_QUALITY_CODE_LABELS = {
	128: '标准',
	192: '较高',
	320: '极高',
	999: '无损',
	1999: '高解析度无损',
	2999: '杜比全景声',
	3999: '高清臻音',
	4999: '超清母带',
	5999: '沉浸环绕声',
	6999: '臻音全景声',
};

const PlaybackModeIcon = (props) => {
	switch (props.playMode) {
		case PLAY_MODES.ORDER:
			return <PlaybackOrderIcon />;
		case PLAY_MODES.REPEAT:
			return <PlaybackRepeatIcon />;
		case PLAY_MODES.AI:
			return <PlaybackAIIcon />;
		case PLAY_MODES.RANDOM:
			return <PlaybackRandomIcon />;
		case PLAY_MODES.ONE:
		default:
			return <PlaybackOneIcon />;
	}
};

const AudioQualityTag = (props) => {
	const asset = AUDIO_QUALITY_ICON_MAP[props.quality];
	const label = String(props.label ?? '').trim() || asset?.label || '';
	const visible = Boolean(asset || label);
	return (
		<div
			className={`rnp-audio-quality${visible ? '' : ' is-empty'}${asset ? ` rnp-audio-quality-${props.quality}` : ''}`}
			aria-hidden={!visible}
			role={visible ? 'img' : undefined}
			aria-label={label || undefined}
			title={label || undefined}
			onClick={props.onClick}
		>
			{visible ? (
				<React.Fragment>
					{asset ? (
						<span
							className="rnp-audio-quality-icon"
							aria-hidden="true"
							dangerouslySetInnerHTML={{ __html: AUDIO_QUALITY_WAVE_ICON }}
						/>
					) : null}
					<span className="rnp-audio-quality-text">{label}</span>
				</React.Fragment>
			) : null}
		</div>
	);
};

const FavoriteButton = (props) => (
	<button
		type="button"
		className={`rnp-cover-favorite-button${props.isFavorite ? ' is-active' : ''}`}
		onClick={props.onToggleFavorite}
		aria-label={props.isFavorite ? 'Unlike song' : 'Like song'}
		title={props.isFavorite ? 'Unlike song' : 'Like song'}
	>
		<FavoriteHeartIcon active={props.isFavorite} />
	</button>
);

const VolumeLowIcon = () => (
	<svg viewBox="0 0 64 64" aria-hidden="true">
		<path
			d="M36.6465 43.4883C35.8721 43.4883 35.2754 43.1836 34.5518 42.498L29.4102 37.6738C29.334 37.6104 29.2578 37.585 29.1562 37.585H25.627C23.5322 37.585 22.3896 36.4043 22.3896 34.208V29.5107C22.3896 27.3145 23.5322 26.1211 25.627 26.1211H29.1689C29.2578 26.1211 29.3467 26.083 29.4102 26.0195L34.5518 21.2334C35.3262 20.4971 35.8975 20.2051 36.6211 20.2051C37.7764 20.2051 38.627 21.1064 38.627 22.2363V41.4951C38.627 42.625 37.7764 43.4883 36.6465 43.4883Z"
			fill="currentColor"
			className="speaker-bounce-1"
		/>
	</svg>
);

const VolumeHighIcon = () => (
	<svg viewBox="0 0 64 64" aria-hidden="true">
		<path
			d="M27.2646 43.4883C26.5029 43.4883 25.9062 43.1836 25.1826 42.498L20.0283 37.6738C19.9648 37.6104 19.876 37.585 19.7871 37.585H16.2578C14.1631 37.585 13.0205 36.4043 13.0205 34.208V29.5107C13.0205 27.3145 14.1631 26.1211 16.2578 26.1211H19.7871C19.8887 26.1211 19.9648 26.083 20.041 26.0195L25.1826 21.2334C25.957 20.4971 26.5156 20.2051 27.252 20.2051C28.4072 20.2051 29.2578 21.1064 29.2578 22.2363V41.4951C29.2578 42.625 28.4072 43.4883 27.2646 43.4883Z"
			fill="currentColor"
			className="speaker-bounce-1"
		/>
		<path
			d="M33.752 37.8645C32.9649 37.3694 32.7998 36.4299 33.4346 35.3762C34.0694 34.3986 34.4375 33.1418 34.4375 31.8342C34.4375 30.5139 34.082 29.257 33.4346 28.2922C32.7871 27.2512 32.9649 26.299 33.752 25.8039C34.4756 25.3469 35.377 25.5246 35.8467 26.1721C36.9385 27.6955 37.586 29.7141 37.586 31.8342C37.586 33.9543 36.9385 35.9729 35.8467 37.4836C35.377 38.1438 34.4756 38.3088 33.752 37.8645Z"
			fill="currentColor"
			className="speaker-bounce-2"
		/>
		<path
			d="M39.4775 41.3937C38.6523 40.9113 38.5508 39.9084 39.1093 39.007C40.4043 37.0011 41.1533 34.4748 41.1533 31.8342C41.1533 29.1935 40.417 26.6545 39.1093 24.6613C38.5508 23.7599 38.6523 22.757 39.4775 22.2619C40.2265 21.8302 41.1406 22.008 41.623 22.7443C43.3369 25.2453 44.3017 28.4826 44.3017 31.8342C44.3017 35.1857 43.3242 38.3976 41.623 40.924C41.1406 41.6603 40.2265 41.8381 39.4775 41.3937Z"
			fill="currentColor"
			className="speaker-bounce-3"
		/>
		<path
			d="M45.1778 44.9611C44.378 44.4787 44.251 43.4884 44.7969 42.5998C46.7012 39.5656 47.8565 35.8712 47.8565 31.8595C47.8565 27.8351 46.7012 24.1408 44.7969 21.1066C44.251 20.2179 44.378 19.2277 45.1778 18.7453C45.9395 18.2882 46.8916 18.5041 47.374 19.2912C49.6211 22.8585 50.9922 27.1623 50.9922 31.8595C50.9922 36.5441 49.6465 40.8605 47.374 44.4279C46.8916 45.2023 45.9395 45.4181 45.1778 44.9611Z"
			fill="currentColor"
			className="speaker-bounce-4"
		/>
	</svg>
);

function AmlLikePlayControls(props) {
	return (
		<div className="am-music-controls">
			<button
				type="button"
				className="am-music-track-btn rnp-amll-play-mode"
				onClick={props.onTogglePlayMode}
				aria-label={`Playback mode: ${getPlaybackModeLabel(props.playMode)}`}
				title={getPlaybackModeLabel(props.playMode)}
			>
				<PlaybackModeIcon playMode={props.playMode} />
			</button>
			<button
				type="button"
				className="am-music-track-prev"
				onClick={props.onPrevious}
				aria-label="Previous"
			>
				<PrevIcon />
			</button>
			<button
				type="button"
				className="am-music-play"
				onClick={props.onTogglePlay}
				aria-label={props.isPlaying ? 'Pause' : 'Play'}
			>
				{props.isPlaying ? <PauseIcon /> : <PlayIcon />}
			</button>
			<button
				type="button"
				className="am-music-track-next"
				onClick={props.onNext}
				aria-label="Next"
			>
				<NextIcon />
			</button>
			<button
				type="button"
				className="am-music-track-btn rnp-amll-playlist"
				onClick={props.onOpenPlaylist}
				aria-label="Playlist"
				title="Playlist"
			>
				<PlaylistIcon />
			</button>
		</div>
	);
}

export function V3PlayerControls(props) {
	const pageOpen = useRnpLyricPageOpen();
	const [songId, setSongId] = useState(getPlayingSongId());
	const [isPlaying, setIsPlaying] = useState(isPlayerPlaying());
	const [duration, setDuration] = useState(getDurationFromPlayingSong());
	const [progress, setProgress] = useState(getCurrentProgressFromPlayer());
	const [sliderValue, setSliderValue] = useState(getCurrentProgressFromPlayer());
	const [volume, setVolume] = useState(getInitialVolume());
	const [playMode, setPlayMode] = useState(getCurrentPlayMode());
	const [audioQuality, setAudioQuality] = useState(getCurrentAudioQuality());
	const [nativeQualityLabel, setNativeQualityLabel] = useState(getNativeQualityLabel());
	const [audioQualityCode, setAudioQualityCode] = useState(getCurrentAudioQualityCode());
	const [isFavorite, setIsFavorite] = useState(isCurrentSongLiked());
	const [isDragging, setIsDragging] = useState(false);
	const [progressPreviewAnchor, setProgressPreviewAnchor] = useState(null);
	const dragValueRef = useRef(sliderValue);
	const isDraggingRef = useRef(false);
	const isVolumeDraggingRef = useRef(false);
	const syncAudioQualityState = () => {
		setAudioQuality(getCurrentAudioQuality());
		setNativeQualityLabel(getNativeQualityLabel());
		setAudioQualityCode(getCurrentAudioQualityCode());
	};
	const syncAccessoryState = () => {
		setPlayMode(getCurrentPlayMode());
		syncAudioQualityState();
		setIsFavorite(isCurrentSongLiked());
	};
	const syncAccessoryStateSoon = () => {
		[80, 180, 360, 700].forEach((delay) => {
			window.setTimeout(syncAccessoryState, delay);
		});
	};

	useEffect(() => {
		isDraggingRef.current = isDragging;
	}, [isDragging]);

	useEffect(() => {
		if (!pageOpen) return;
		const footer = document.querySelector('footer');
		const observer = new MutationObserver(syncAccessoryState);

		syncAccessoryState();
		if (footer) {
			observer.observe(footer, {
				attributes: true,
				attributeFilter: ['aria-label', 'aria-pressed', 'class', 'data-active', 'data-checked', 'data-state', 'title'],
				characterData: true,
				childList: true,
				subtree: true,
			});
		}
		appendRegisterCall('Load', 'audioplayer', syncAccessoryStateSoon);

		return () => {
			observer.disconnect();
			removeRegisterCall('Load', 'audioplayer', syncAccessoryStateSoon);
		};
	}, [pageOpen]);

	useEffect(() => {
		if (!pageOpen) return;
		const syncTrackState = () => {
			const currentSongId = getPlayingSongId();
			const currentDuration = getDurationFromPlayingSong();
			const currentProgress = getCurrentProgressFromPlayer();
			setSongId(currentSongId);
			setDuration(currentDuration);
			setIsPlaying(isPlayerPlaying());
			syncAudioQualityState();
			if (!isDraggingRef.current) {
				setProgress(currentProgress);
				setSliderValue(currentProgress);
				dragValueRef.current = currentProgress;
			}
		};
		const syncVolumeState = () => {
			const currentVolume = getCurrentVolumeFromPlayer();
			if (currentVolume !== null && !isVolumeDraggingRef.current) {
				setVolume(currentVolume);
			}
		};

		syncTrackState();
		syncVolumeState();

		const onPlayStateChange = (nextSongId, nextStateId) => {
			const nextIsPlaying = getIsPlayingFromPlayStateEvent(nextStateId ?? nextSongId);
			const resolvedSongId = nextStateId === undefined ? getPlayingSongId() : nextSongId;
			setSongId(String(resolvedSongId || getPlayingSongId() || '').trim());
			setIsPlaying(nextIsPlaying ?? isPlayerPlaying());
			syncAudioQualityState();
		};

		const onPlayProgressChange = (nextSongId, nextProgress) => {
			const normalizedSongId = String(nextSongId || getPlayingSongId() || '').trim();
			const normalizedProgress = Math.max(0, normalizeNumber(nextProgress));
			setSongId(normalizedSongId);
			setProgress(normalizedProgress);
			setDuration((currentDuration) => {
				const resolvedDuration = getDurationFromPlayingSong();
				return resolvedDuration > 0 ? resolvedDuration : currentDuration;
			});
			if (!isDraggingRef.current) {
				setSliderValue(normalizedProgress);
				dragValueRef.current = normalizedProgress;
			}
		};

		const onSongLoad = (nextSongId) => {
			const normalizedSongId = String(nextSongId || getPlayingSongId() || '').trim();
			const resolvedDuration = getDurationFromPlayingSong();
			setSongId(normalizedSongId);
			setDuration(resolvedDuration);
			setProgress(0);
			setIsPlaying(isPlayerPlaying());
			syncAudioQualityState();
			if (!isDraggingRef.current) {
				setSliderValue(0);
				dragValueRef.current = 0;
			}
		};

		const onVolumeChange = (...args) => {
			const nextVolume = getVolumeFromEventArgs(...args) ?? getCurrentVolumeFromPlayer();
			if (nextVolume !== null) {
				setVolume(nextVolume);
			}
		};

		appendRegisterCall('PlayState', 'audioplayer', onPlayStateChange);
		appendRegisterCall('PlayProgress', 'audioplayer', onPlayProgressChange);
		appendRegisterCall('Load', 'audioplayer', onSongLoad);
		appendRegisterCall('Volume', 'audioplayer', onVolumeChange);
		window.addEventListener('storage', syncVolumeState);
		const volumeSyncTimer = window.setInterval(syncVolumeState, 700);

		return () => {
			removeRegisterCall('PlayState', 'audioplayer', onPlayStateChange);
			removeRegisterCall('PlayProgress', 'audioplayer', onPlayProgressChange);
			removeRegisterCall('Load', 'audioplayer', onSongLoad);
			removeRegisterCall('Volume', 'audioplayer', onVolumeChange);
			window.removeEventListener('storage', syncVolumeState);
			window.clearInterval(volumeSyncTimer);
		};
	}, [pageOpen]);

	useEffect(() => {
		if (!isDragging) {
			setSliderValue(progress);
			dragValueRef.current = progress;
		}
	}, [isDragging, progress]);

	const sliderMax = useMemo(() => {
		return Math.max(duration, sliderValue, progress, 1);
	}, [duration, progress, sliderValue]);

	const remainText = useMemo(() => {
		return `-${formatTime(Math.max(duration - sliderValue, 0))}`;
	}, [duration, sliderValue]);

	const progressStateTimeRef = useRef(0);
	const handleProgressChange = (nextValue) => {
		const normalizedValue = Math.max(0, normalizeNumber(nextValue));
		dragValueRef.current = normalizedValue;
		// 填充条由滑块组件 DOM 直绘；React 状态（时间文字等）节流到 50ms，松手时全量同步
		const now = Date.now();
		if (now - progressStateTimeRef.current >= 50) {
			progressStateTimeRef.current = now;
			setSliderValue(normalizedValue);
		}
	};

	const handleProgressCommit = (nextValue) => {
		const normalizedValue = Math.max(0, normalizeNumber(nextValue));
		dragValueRef.current = normalizedValue;
		setSliderValue(normalizedValue);
		setProgress(normalizedValue);
		setIsDragging(false);
		seekToProgress(songId, normalizedValue);
	};

	const volumeWriteTimeRef = useRef(0);
	const volumeStateTimeRef = useRef(0);
	const handleVolumeChange = (nextValue) => {
		const normalizedValue = clamp(normalizeNumber(nextValue), 0, 1);
		// 拖动中：界面状态 100ms 节流、原生音量写入 120ms 节流，填充条由滑块 DOM 直绘保证跟手
		const now = Date.now();
		if (now - volumeStateTimeRef.current >= 100) {
			volumeStateTimeRef.current = now;
			setVolume(normalizedValue);
		}
		if (now - volumeWriteTimeRef.current >= 120) {
			volumeWriteTimeRef.current = now;
			setPlayerVolume(normalizedValue, { syncStore: false }); // 拖动中只走 IPC 出声，redux 松手时统一同步
		}
	};

	const handleVolumeCommit = (nextValue) => {
		isVolumeDraggingRef.current = false;
		const normalizedValue = clamp(normalizeNumber(nextValue), 0, 1);
		setVolume(normalizedValue);
		setPlayerVolume(normalizedValue); // 松手时写入最终值
	};

	const syncPlaybackStateSoon = () => {
		window.setTimeout(() => {
			setIsPlaying(isPlayerPlaying());
		}, 120);
	};

	const handleTogglePlay = () => {
		const didClick = clickTransportButton('play');
		if (didClick) {
			setIsPlaying((currentPlaying) => !currentPlaying);
		}
		syncPlaybackStateSoon();
	};

	const handleTogglePlayMode = () => {
		if (clickButton(getPlayModeButton())) {
			syncAccessoryStateSoon();
		}
	};

	const handleToggleFavorite = () => {
		const favoriteButton = getFavoriteButton();
		if (!favoriteButton) {
			return;
		}

		const currentFavorite = isCurrentSongLiked();
		setIsFavorite(!currentFavorite);
		if (clickButton(favoriteButton)) {
			syncAccessoryStateSoon();
		} else {
			setIsFavorite(currentFavorite);
		}
	};

	const handleOpenPlaylist = () => {
		clickButton(getPlaylistButton());
	};

	const handleOpenQualityMenu = async (event) => {
		const point = event?.nativeEvent ?? event ?? {};
		const x = Number(point.clientX) || window.innerWidth / 2;
		const y = Number(point.clientY) || window.innerHeight / 2;
		// 与原生弹窗一致：tagSelectionMeta 为空的档位（杜比全景声、较高）不进切换菜单
		const tiers = (await resolveAvailableAudioQualities(songId)).filter((tier) => tier.inMenu !== false);
		if (tiers.length === 0) {
			// 拿不到档位列表时回退原生唤起流程
			if (typeof props.onOpenQualityMenu === 'function' && props.onOpenQualityMenu()) {
				return;
			}
			console.warn('[RNP] 无法获取当前歌曲的可用音质档位');
			return;
		}

		const currentCode = getCurrentAudioQualityCode();
		const vipInfo = getHostVipInfo();

		showContextMenu(x, y, tiers.map((tier) => {
			const locked = isQualityTierLocked(tier, vipInfo);
			const isCurrent = tier.code === currentCode;
			const lockHint = locked ? (tier.vipType === 'svip' ? '（SVIP）' : '（VIP）') : '';
			return {
				label: `${isCurrent ? '✓ ' : ''}${tier.label}${lockHint}`,
				callback: locked ? null : () => {
					if (switchAudioQuality(tier, getCurrentProgressFromPlayer())) {
						syncAccessoryStateSoon();
					}
				},
			};
		}));
	};

	return (
		<React.Fragment>
			<div className="rnp-v3-controls">
				<div className="am-music-progress-control">
					<V3Slider
						className="rnp-amll-progress-slider"
						min={0}
						max={sliderMax}
						value={Math.min(sliderValue, sliderMax)}
						onBeforeChange={() => setIsDragging(true)}
						onChange={handleProgressChange}
						onAfterChange={handleProgressCommit}
						trackRef={setProgressPreviewAnchor}
					/>
					<div className="am-music-progress-tips">
						<div>{formatTime(sliderValue)}</div>
						<AudioQualityTag quality={audioQuality} label={nativeQualityLabel || AUDIO_QUALITY_CODE_LABELS[audioQualityCode] || ''} onClick={handleOpenQualityMenu} />
						<div>{remainText}</div>
					</div>
					{progressPreviewAnchor ? <ProgressbarPreview dom={progressPreviewAnchor} /> : null}
				</div>
				<AmlLikePlayControls
					isPlaying={isPlaying}
					playMode={playMode}
					onPrevious={() => {
						playPreviousSong();
					}}
					onTogglePlay={handleTogglePlay}
					onTogglePlayMode={handleTogglePlayMode}
					onOpenPlaylist={handleOpenPlaylist}
					onNext={() => {
						playNextSong();
					}}
				/>
				<div className="am-music-volume-controls">
					<V3Slider
						className="rnp-amll-volume-slider"
						min={0}
						max={1}
						step={0.01}
						value={volume}
						beforeIcon={<VolumeLowIcon />}
						afterIcon={<VolumeHighIcon />}
						onBeforeChange={() => {
							isVolumeDraggingRef.current = true;
						}}
						onChange={handleVolumeChange}
						onAfterChange={handleVolumeCommit}
					/>
				</div>
			</div>
			{props.coverFavoriteHost ? createPortal(
				<FavoriteButton
					isFavorite={isFavorite}
					onToggleFavorite={handleToggleFavorite}
				/>,
				props.coverFavoriteHost
			) : null}
		</React.Fragment>
	);
}
