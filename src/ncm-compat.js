const ROOT_STORE_CANDIDATES = [
	() => document.getElementById('root')?._reactRootContainer?._internalRoot?.current?.child?.child?.memoizedProps?.store,
	() => document.getElementById('root')?._reactRootContainer?._internalRoot?.current?.child?.memoizedProps?.store,
	() => document.getElementById('root')?._reactRootContainer?._internalRoot?.current?.memoizedProps?.store,
	() => document.getElementById('root')?._reactRootContainer?._internalRoot?.current?.memoizedState?.element?.props?.store,
];

const AMLL_PLAYER_BUTTON_SELECTOR = '#btn_pc_minibar_play';
const V3_PLAY_BUTTON_SELECTOR = 'footer > * > * > .middle > *:nth-child(1) > button:nth-child(3)';
const V3_FAVORITE_BUTTON_SELECTOR = 'footer .left button:nth-child(1)';
const V3_PLAY_MODE_BUTTON_SELECTOR = 'footer > * > * > .middle > *:nth-child(1) > button:nth-child(1)';
const LEGACY_FAVORITE_BUTTON_SELECTOR = '.m-pinfo .btn.btn-love';
const PAUSE_TEXT_PATTERN = /pause|\u6682\u505c/;
const TRANSPORT_LABEL_PATTERNS = {
	previous: /previous|prev|rewind|back|last|\u4e0a\u4e00\u9996|\u4e0a\u4e00\u66f2|\u4e0a\u9996|\u4e0a\u66f2/,
	next: /next|forward|\u4e0b\u4e00\u9996|\u4e0b\u4e00\u66f2|\u4e0b\u9996|\u4e0b\u66f2/,
	play: /play|pause|\u64ad\u653e|\u6682\u505c/,
};
const PLAY_MODE_LABEL_PATTERN = /play.?mode|playback.?mode|shuffle|random|order|repeat|loop|singleloop|single|cycle|\u64ad\u653e\u6a21\u5f0f|\u5fc3\u52a8\u6a21\u5f0f|\u968f\u673a|\u987a\u5e8f|\u5faa\u73af|\u5355\u66f2|\u5217\u8868\u5faa\u73af/;
const PLAY_MODE_EXCLUDE_PATTERN = /playlist|queue|\u64ad\u653e\u5217\u8868|\u64ad\u653e\u961f\u5217|\u6b4c\u66f2\u5217\u8868|\u6b4c\u5355/;
const PLAYLIST_LABEL_PATTERN = /playlist|queue|\u64ad\u653e\u5217\u8868|\u64ad\u653e\u961f\u5217/;
const AUDIO_QUALITY_LABEL_PATTERN = /audio.?quality|quality|音质|无损|极高|较高|标准|高解析度|超清母带|臻音|沉浸|hi-?res|dolby|杜比|环绕声/i;
export const PLAY_MODES = {
	ORDER: 'type-order',
	REPEAT: 'type-repeat',
	AI: 'type-ai',
	ONE: 'type-one',
	RANDOM: 'type-random',
};
export const AUDIO_QUALITY_TYPES = {
	NORMAL: 'normal',
	HIGH: 'high',
	LOSSLESS: 'lossless',
	HIRES: 'hires',
	DOLBY_ATMOS: 'dolbyatmos',
	LOCAL: 'local',
};

const normalizeString = (value) => String(value ?? '').trim();
const normalizeClassName = (value) => {
	if (typeof value === 'string') {
		return value;
	}
	if (typeof value?.baseVal === 'string') {
		return value.baseVal;
	}
	return normalizeString(value);
};
const registeredEvents = new Set();
const registeredCallbacks = new Map();

export const getNCMStore = () => {
	for (const getStore of ROOT_STORE_CANDIDATES) {
		try {
			const store = getStore();
			if (store?.getState && store?.subscribe) {
				return store;
			}
		} catch (error) {
			console.debug('Failed to resolve NCM store candidate', error);
		}
	}
	return null;
};

export const dispatchNCMAction = (action) => {
	const store = getNCMStore();
	if (typeof store?.dispatch !== 'function') {
		return false;
	}

	try {
		store.dispatch(action);
		return true;
	} catch (error) {
		console.warn('Failed to dispatch NCM action', action, error);
		return false;
	}
};

export const jumpToAdjacentTrack = (flag) => dispatchNCMAction({
	type: 'playingList/jump2Track',
	payload: {
		flag,
		type: 'call',
		triggerScene: 'miniBar',
	},
});

export const getPlayingState = () => {
	const state = getNCMStore()?.getState?.();
	return state?.playing ?? null;
};

export const getPlayingSong = () => {
	const playingState = getPlayingState();
	if (playingState) {
		return playingState;
	}

	return null;
};

export const getCurrentAudioQuality = () => {
	const playingSong = getPlayingSong();
	const bitrate = Number(playingSong?.resourcePlayingQuality);
	const envSound = normalizeString(playingSong?.resourcePlayingEnvSound).toLowerCase();
	const trackFileType = normalizeString(playingSong?.trackFileType).toLowerCase();

	if (envSound === 'dolby') {
		return AUDIO_QUALITY_TYPES.DOLBY_ATMOS;
	}
	if (trackFileType === 'local') {
		return AUDIO_QUALITY_TYPES.LOCAL;
	}
	if (!Number.isFinite(bitrate)) {
		return AUDIO_QUALITY_TYPES.LOCAL;
	}
	if (bitrate <= 192) {
		return AUDIO_QUALITY_TYPES.NORMAL;
	}
	if (bitrate <= 320) {
		return AUDIO_QUALITY_TYPES.HIGH;
	}
	if (bitrate <= 999) {
		return AUDIO_QUALITY_TYPES.LOSSLESS;
	}
	if (bitrate <= 1999) {
		return AUDIO_QUALITY_TYPES.HIRES;
	}
	return AUDIO_QUALITY_TYPES.HIRES;
};

export const getPlayingSongId = () => {
	const playingSong = getPlayingSong();
	const candidates = [
		playingSong?.resourceTrackId,
		playingSong?.originFromTrack?.lrcid,
		playingSong?.originFromTrack?.track?.tid,
		playingSong?.curTrack?.id,
		playingSong?.id,
		playingSong?.data?.id,
	];

	for (const candidate of candidates) {
		const normalized = normalizeString(candidate);
		if (normalized) {
			return normalized;
		}
	}

	return '';
};

export const getLyricApiUrl = (songId) => {
	const normalizedSongId = normalizeString(songId);
	if (!normalizedSongId) {
		return '';
	}

	return `${window?.APP_CONF?.domain ?? 'https://music.163.com'}/api/song/lyric/v1?tv=0&lv=0&rv=0&kv=0&yv=0&ytv=0&yrv=0&cp=false&id=${normalizedSongId}`;
};

export const fetchLyricsBySongId = async (songId, { signal } = {}) => {
	const lyricApiUrl = getLyricApiUrl(songId);
	if (!lyricApiUrl) {
		return null;
	}

	const response = await fetch(lyricApiUrl, { signal });
	if (!response.ok) {
		throw new Error(`Failed to fetch lyrics: ${response.status} ${response.statusText}`);
	}

	return response.json();
};

export const getSongDetailApiUrl = (songId) => {
	const normalizedSongId = normalizeString(songId);
	if (!/^\d+$/.test(normalizedSongId)) {
		return '';
	}

	const domain = window?.APP_CONF?.domain ?? 'https://music.163.com';
	return `${domain}/api/song/detail/?id=${normalizedSongId}&ids=${encodeURIComponent(`[${normalizedSongId}]`)}`;
};

export const fetchSongDetailBySongId = async (songId, { signal } = {}) => {
	const songDetailApiUrl = getSongDetailApiUrl(songId);
	if (!songDetailApiUrl) {
		return null;
	}

	const response = await fetch(songDetailApiUrl, { signal });
	if (!response.ok) {
		throw new Error(`Failed to fetch song detail: ${response.status} ${response.statusText}`);
	}

	const payload = await response.json();
	return payload?.songs?.[0] ?? null;
};

const getDirectPlayerButton = () => (
	document.querySelector(AMLL_PLAYER_BUTTON_SELECTOR)
	|| document.querySelector(V3_PLAY_BUTTON_SELECTOR)
);

export const getPlayerButton = () => (
	findPlayButtonInButtons(sortButtonsByPosition(getFooterButtons()))
	|| getDirectPlayerButton()
);

export const getPlayingPlayerButton = () => (
	document.querySelector(`${AMLL_PLAYER_BUTTON_SELECTOR}.play-pause-btn`)
);

export const getPausedPlayerButton = () => (
	document.querySelector(`${AMLL_PLAYER_BUTTON_SELECTOR}:not(.play-pause-btn)`)
);

export const getIsPlayingFromPlayStateEvent = (stateId) => {
	const state = normalizeString(stateId).toLowerCase().split('|').pop();
	if (state === 'pause') {
		return false;
	}
	if (state === 'resume') {
		return true;
	}
	return null;
};

export const isPlayerButtonPlaying = (button = getPlayerButton()) => {
	if (!button) {
		return false;
	}

	const stateText = [
		button.getAttribute('aria-label'),
		button.getAttribute('title'),
		button.textContent,
	].join(' ').toLowerCase();
	return (
		button.classList?.contains('btnp-pause') ||
		button.classList?.contains('play-pause-btn') ||
		PAUSE_TEXT_PATTERN.test(stateText)
	);
};

export const isPlayerPlaying = () => isPlayerButtonPlaying(getPlayerButton());

const getElementDescriptor = (element) => {
	if (!element) {
		return '';
	}

	const parts = [
		element.getAttribute?.('aria-label'),
		element.getAttribute?.('title'),
		element.getAttribute?.('aria-pressed'),
		element.getAttribute?.('data-state'),
		element.getAttribute?.('data-active'),
		element.getAttribute?.('data-checked'),
		element.getAttribute?.('data-testid'),
		element.getAttribute?.('data-action'),
		normalizeClassName(element.className),
		element.textContent,
	];

	const childDescriptors = Array.from(
		element.querySelectorAll?.('[aria-label], [title], [aria-pressed], [data-state], [data-active], [data-checked], [data-testid], [data-action], [class]') ?? []
	).flatMap((child) => [
		child.getAttribute?.('aria-label'),
		child.getAttribute?.('title'),
		child.getAttribute?.('aria-pressed'),
		child.getAttribute?.('data-state'),
		child.getAttribute?.('data-active'),
		child.getAttribute?.('data-checked'),
		child.getAttribute?.('data-testid'),
		child.getAttribute?.('data-action'),
		normalizeClassName(child.className),
	]);

	return [...parts, ...childDescriptors].join(' ').toLowerCase();
};

const isPlayModeButton = (button) => {
	const descriptor = getElementDescriptor(button);
	return PLAY_MODE_LABEL_PATTERN.test(descriptor) && !PLAY_MODE_EXCLUDE_PATTERN.test(descriptor);
};

const isPlaylistButton = (button) => {
	const descriptor = getElementDescriptor(button);
	return PLAYLIST_LABEL_PATTERN.test(descriptor);
};

const getPlayModeFromDescriptor = (descriptor) => {
	const normalizedDescriptor = normalizeString(descriptor).toLowerCase();
	if (!normalizedDescriptor) {
		return null;
	}

	if (/heart.?mode|intelligence|\bai\b|\u5fc3\u52a8\u6a21\u5f0f/.test(normalizedDescriptor)) {
		return PLAY_MODES.AI;
	}
	if (/single.?loop|single.?repeat|repeat.?one|\u5355\u66f2\u5faa\u73af/.test(normalizedDescriptor)) {
		return PLAY_MODES.ONE;
	}
	if (/shuffle|random|\u968f\u673a\u64ad\u653e|\u968f\u673a/.test(normalizedDescriptor)) {
		return PLAY_MODES.RANDOM;
	}
	if (/order|sequence|\u987a\u5e8f\u64ad\u653e|\u987a\u5e8f/.test(normalizedDescriptor)) {
		return PLAY_MODES.ORDER;
	}
	if (/list.?loop|list.?repeat|repeat|loop|\u5217\u8868\u5faa\u73af|\u5faa\u73af\u64ad\u653e|\u5faa\u73af/.test(normalizedDescriptor)) {
		return PLAY_MODES.REPEAT;
	}

	return null;
};

const hasTransportLabel = (button, action) => (
	TRANSPORT_LABEL_PATTERNS[action]?.test(getElementDescriptor(button))
);

const isLikelyPlayButton = (button) => (
	button?.matches?.(AMLL_PLAYER_BUTTON_SELECTOR)
	|| button?.matches?.(V3_PLAY_BUTTON_SELECTOR)
	|| isPlayerButtonPlaying(button)
);

const findPlayButtonInButtons = (buttons) => (
	buttons.find(isLikelyPlayButton)
	|| buttons.find((button) => (
		hasTransportLabel(button, 'play')
		&& !isPlayModeButton(button)
		&& !PLAY_MODE_EXCLUDE_PATTERN.test(getElementDescriptor(button))
	))
	|| null
);

const isInferredPlayModeCandidate = (button) => {
	if (!button || button.disabled) {
		return false;
	}

	const descriptor = getElementDescriptor(button);
	return (
		!PLAY_MODE_EXCLUDE_PATTERN.test(descriptor)
		&& !isLikelyPlayButton(button)
		&& !hasTransportLabel(button, 'previous')
		&& !hasTransportLabel(button, 'next')
	);
};

const isInferredPlaylistCandidate = (button) => {
	if (!button || button.disabled) {
		return false;
	}

	return (
		!isPlayModeButton(button)
		&& !isLikelyPlayButton(button)
		&& !hasTransportLabel(button, 'previous')
		&& !hasTransportLabel(button, 'next')
	);
};

const getFooterButtons = () => Array.from(document.querySelectorAll('footer .middle button'))
	.filter((button) => !button.disabled);

const sortButtonsByPosition = (buttons) => [...buttons].sort((first, second) => {
	const firstRect = first.getBoundingClientRect?.() ?? { left: 0, top: 0 };
	const secondRect = second.getBoundingClientRect?.() ?? { left: 0, top: 0 };
	if (Math.abs(firstRect.top - secondRect.top) > 4) {
		return firstRect.top - secondRect.top;
	}
	if (firstRect.left !== secondRect.left) {
		return firstRect.left - secondRect.left;
	}
	return 0;
});

const findButtonByActionLabel = (buttons, action) => {
	const pattern = TRANSPORT_LABEL_PATTERNS[action];
	return buttons.find((button) => pattern?.test(getElementDescriptor(button))) ?? null;
};

const findButtonGroupAround = (button) => {
	if (!button) {
		return [];
	}

	for (let node = button.parentElement; node && node !== document.body; node = node.parentElement) {
		const buttons = sortButtonsByPosition(Array.from(node.querySelectorAll('button')).filter((candidate) => !candidate.disabled));
		if (buttons.length >= 3 && buttons.includes(button)) {
			return buttons;
		}
	}

	return [];
};

const findFooterTransportGroup = () => {
	const footerButtons = sortButtonsByPosition(getFooterButtons());
	const playButton = findPlayButtonInButtons(footerButtons);

	if (playButton) {
		const group = findButtonGroupAround(playButton);
		return group.length > 0 ? group : footerButtons;
	}

	return footerButtons;
};

const findAdjacentTransportButton = (action) => {
	const footerGroup = findFooterTransportGroup();
	if (footerGroup.length < 3) {
		return null;
	}

	const playButton = findPlayButtonInButtons(footerGroup);
	const playIndex = footerGroup.indexOf(playButton);
	if (playIndex < 0) {
		return null;
	}

	return action === 'previous'
		? footerGroup[playIndex - 1] ?? null
		: footerGroup[playIndex + 1] ?? null;
};

const findInferredPlayModeButton = () => {
	const footerGroup = sortButtonsByPosition(getFooterButtons());
	const playButton = findPlayButtonInButtons(footerGroup);
	const playIndex = footerGroup.indexOf(playButton);
	if (playIndex < 0) {
		return null;
	}

	const previousButton = findButtonByActionLabel(footerGroup, 'previous') ?? footerGroup[playIndex - 1] ?? null;
	const previousIndex = footerGroup.indexOf(previousButton);
	const candidates = [
		footerGroup[previousIndex - 1],
		footerGroup[playIndex - 2],
		footerGroup[0],
	].filter(Boolean);

	return candidates.find(isInferredPlayModeCandidate) ?? null;
};

const findInferredPlaylistButton = () => {
	const footerGroup = sortButtonsByPosition(getFooterButtons());
	const playButton = findPlayButtonInButtons(footerGroup);
	const playIndex = footerGroup.indexOf(playButton);
	if (playIndex < 0) {
		return null;
	}

	const nextButton = findButtonByActionLabel(footerGroup, 'next') ?? footerGroup[playIndex + 1] ?? null;
	const nextIndex = footerGroup.indexOf(nextButton);
	const candidates = [
		footerGroup[nextIndex + 1],
		footerGroup[playIndex + 2],
		footerGroup[footerGroup.length - 1],
	].filter(Boolean);

	return candidates.find(isInferredPlaylistCandidate) ?? null;
};

export const getTransportButton = (action) => {
	const playerGroup = findButtonGroupAround(getPlayerButton());
	const searchGroups = [
		playerGroup,
		getFooterButtons(),
	].filter((buttons) => buttons.length > 0);

	for (const buttons of searchGroups) {
		const labelledButton = action === 'play'
			? findPlayButtonInButtons(buttons)
			: findButtonByActionLabel(buttons, action);
		if (labelledButton) {
			return labelledButton;
		}
	}

	if (action === 'play') {
		return getPlayerButton();
	}

	return findAdjacentTransportButton(action);
};

export const getFavoriteButton = () => (
	document.querySelector(V3_FAVORITE_BUTTON_SELECTOR)
	|| document.querySelector(LEGACY_FAVORITE_BUTTON_SELECTOR)
);

export const getPlayModeButton = () => {
	const exactButton = document.querySelector(V3_PLAY_MODE_BUTTON_SELECTOR);
	if (exactButton && isPlayModeButton(exactButton)) {
		return exactButton;
	}

	return findInferredPlayModeButton()
		?? getFooterButtons().find(isPlayModeButton)
		?? null;
};

export const getPlaylistButton = () => (
	findInferredPlaylistButton()
	?? getFooterButtons().find(isPlaylistButton)
	?? null
);

// 在原生 footer 中定位音质入口元素：不限于 button，取最内层匹配节点
export const getQualityElement = () => {
	const footer = document.querySelector('footer');
	if (!footer) {
		return null;
	}
	const candidates = Array.from(
		footer.querySelectorAll('button, [role="button"], a, span, div')
	).filter((element) => AUDIO_QUALITY_LABEL_PATTERN.test(getElementDescriptor(element)));
	if (candidates.length === 0) {
		return null;
	}
	const leaves = candidates.filter((element) => (
		!candidates.some((other) => other !== element && element.contains(other))
	));
	return leaves[0] ?? candidates[0];
};

export const getQualityButton = () => {
	const element = getQualityElement();
	if (!element) {
		return null;
	}
	return element.closest('button, [role="button"], a') ?? element;
};

// 原生底部栏音质入口的文本是当前档位的权威信息，读不到再回退到码率映射
export const getNativeQualityLabel = () => {
	const text = normalizeString(getQualityElement()?.textContent);
	return text && text.length <= 12 ? text : '';
};

// ---- 音质直切（绕过原生弹窗，直接派发 redux action，逆向自客户端 playing/switchQuality saga）----

// 档位表与客户端主表一致（前端包内音质枚举 + 档位配置）：
// 顺序 = 原生弹窗自上而下（空间音效组在前、音质组在后，组内按 bitRate 降序）；
// inMenu: false 对应原生 tagSelectionMeta 为 null 的档位（杜比全景声、较高），
// 不出现在切换菜单，仅用于展示当前档位
export const NCM_QUALITY_TIERS = [
	{ code: 5999, key: 'sky', label: '沉浸环绕声', type: 'envSound', vipType: 'svip' },
	{ code: 6999, key: 'vivid', label: '臻音全景声', type: 'soundQuality', vipType: 'svip' },
	{ code: 4999, key: 'jymaster', label: '超清母带', type: 'soundQuality', vipType: 'svip' },
	{ code: 3999, key: 'jyeffect', label: '高清臻音', type: 'soundQuality', vipType: 'vip' },
	{ code: 2999, key: 'dolby', label: '杜比全景声', type: 'envSound', vipType: 'svip', inMenu: false },
	{ code: 1999, key: 'hires', label: '高解析度无损', type: 'soundQuality', vipType: 'vip' },
	{ code: 999, key: 'lossless', label: '无损', type: 'soundQuality', vipType: 'vip' },
	{ code: 320, key: 'exhigh', label: '极高', type: 'soundQuality', vipType: 'free' },
	{ code: 192, key: 'higher', label: '较高', type: 'soundQuality', vipType: 'free', inMenu: false },
	{ code: 128, key: 'standard', label: '标准', type: 'soundQuality', vipType: 'free' },
];

// 高档位可用性看 privilege.flag 的对应位（与客户端一致）：
// hires=12, dolby=14, jymaster=16, jyeffect=17, sky=18, vivid=21
const QUALITY_FLAG_BITS = {
	1999: 12,
	2999: 14,
	3999: 17,
	4999: 16,
	5999: 18,
	6999: 21,
};

// 从 privilege 对象计算曲目可用的档位代号（flag 位 + chargeInfoList + maxbr 三路并集）
const getQualityCodesFromPrivilege = (privilege) => {
	const codes = new Set();
	if (!privilege) {
		return codes;
	}
	const flag = Number(privilege.flag) || 0;
	if (flag > 0) {
		for (const [code, bit] of Object.entries(QUALITY_FLAG_BITS)) {
			if (flag & (1 << bit)) {
				codes.add(Number(code));
			}
		}
	}
	for (const item of privilege.chargeInfoList ?? []) {
		const rate = Math.ceil(Number(item?.rate ?? 0) / 1000);
		if (rate > 0) {
			codes.add(rate);
		}
	}
	// 低档（hires 以下）按 maxbr 上限；maxSongBr/maxbr 单位可能是 bps 或 kbps，两种都兼容
	const maxbr = Number(privilege.maxSongBr ?? privilege.playMaxbr ?? privilege.maxbr ?? 0);
	if (maxbr > 0) {
		const maxbrKbps = maxbr >= 10000 ? maxbr / 1000 : maxbr;
		for (const tier of NCM_QUALITY_TIERS) {
			if (tier.code < 1999 && tier.code <= maxbrKbps) {
				codes.add(tier.code);
			}
		}
	}
	return codes;
};

// 歌曲资源对象 → 档位代号：已知字段名直接映射；未知字段按 br/1000 匹配，
// 客户端新增档位（如臻音全景声）字段名未知时也能识别
const getQualityCodesFromResources = (resources) => {
	const codes = new Set();
	if (!resources || typeof resources !== 'object') {
		return codes;
	}
	for (const [field, value] of Object.entries(resources)) {
		const knownCode = QUALITY_RESOURCE_FIELD_TO_CODE[field];
		if (knownCode) {
			if (value && Number(value.size ?? value) > 0) {
				codes.add(knownCode);
			}
			continue;
		}
		const code = Math.round(Number(value?.br ?? 0) / 1000);
		if (code > 0 && Number(value?.size ?? 0) > 0 && NCM_QUALITY_TIERS.some((tier) => tier.code === code)) {
			codes.add(code);
		}
	}
	return codes;
};

// 播放状态里的 track 是精简对象，高档位资源信息常常缺失，仅作兜底
const QUALITY_TIER_TRACK_FIELDS = {
	1999: 'hr',
	2999: 'db',
	3999: 'je',
	4999: 'jm',
	5999: 'sk',
	6999: 'vd',
};

const getPlayingTrack = () => {
	const playingSong = getPlayingSong();
	return playingSong?.curTrack
		?? playingSong?.originFromTrack?.track
		?? playingSong?.track
		?? null;
};

// 当前歌曲可切换的音质档位（规则对齐客户端：低档不超过 maxbr，高档看 privilege.flag 对应位）
export const getAvailableAudioQualities = () => {
	const track = getPlayingTrack();
	if (!track) {
		return [];
	}
	const privilege = track?.privilege ?? getPlayingSong()?.resourcePrivilege ?? {};
	const codes = getQualityCodesFromPrivilege(privilege);
	if (codes.size === 0) {
		for (const tier of NCM_QUALITY_TIERS) {
			if (tier.code < 1999) {
				if (tier.code <= 320) {
					codes.add(tier.code);
				}
			} else if (track[QUALITY_TIER_TRACK_FIELDS[tier.code]]) {
				codes.add(tier.code);
			}
		}
	}
	return NCM_QUALITY_TIERS.filter((tier) => codes.has(tier.code));
};

// 播放状态里的 track 是精简对象，高档位资源信息常常缺失；
// 权威来源是 /api/song/enhance/privilege 的 chargeInfoList（原生音质弹窗同款数据）
const songPrivilegeCache = new Map();

export const fetchSongPrivilegeBySongId = async (songId, { signal } = {}) => {
	const normalizedSongId = normalizeString(songId);
	if (!/^\d+$/.test(normalizedSongId)) {
		return null;
	}
	if (songPrivilegeCache.has(normalizedSongId)) {
		return songPrivilegeCache.get(normalizedSongId);
	}

	const domain = window?.APP_CONF?.domain ?? 'https://music.163.com';
	const response = await fetch(`${domain}/api/song/enhance/privilege`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: `ids=${encodeURIComponent(`[${normalizedSongId}]`)}`,
		signal,
	});
	if (!response.ok) {
		return null;
	}
	const privilege = (await response.json())?.data?.[0] ?? null;
	if (songPrivilegeCache.size > 200) {
		songPrivilegeCache.clear();
	}
	songPrivilegeCache.set(normalizedSongId, privilege);
	return privilege;
};

// 数据源与原生音质弹窗一致：/api/song/music/detail/get 返回歌曲各档位资源（l/m/h/sq/hr/db/je/jm/sk）
// 注意：不要加 vd —— 客户端里 vd 是音质对象内部的 Volume Delta 字段，并非臻音全景声的资源字段；
// 新增档位由 getQualityCodesFromResources 按 br/1000 兜底识别
const QUALITY_RESOURCE_FIELD_TO_CODE = {
	l: 128,
	m: 192,
	h: 320,
	sq: 999,
	hr: 1999,
	db: 2999,
	je: 3999,
	jm: 4999,
	sk: 5999,
};

const songQualityResourceCache = new Map();

export const fetchSongQualityResourcesBySongId = async (songId, { signal } = {}) => {
	const normalizedSongId = normalizeString(songId);
	if (!/^\d+$/.test(normalizedSongId)) {
		return null;
	}
	if (songQualityResourceCache.has(normalizedSongId)) {
		return songQualityResourceCache.get(normalizedSongId);
	}

	const domain = window?.APP_CONF?.domain ?? 'https://music.163.com';
	const response = await fetch(`${domain}/api/song/music/detail/get`, {
		method: 'POST',
		headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
		body: `songId=${normalizedSongId}&immerseType=c51`,
		signal,
	});
	if (!response.ok) {
		return null;
	}
	const data = (await response.json())?.data ?? null;
	if (songQualityResourceCache.size > 200) {
		songQualityResourceCache.clear();
	}
	songQualityResourceCache.set(normalizedSongId, data);
	return data;
};

// 播放状态里可能出现多种 ID：audioplayer 事件回调给的轨道 ID 不一定是歌曲 ID，
// 直接拿去请求歌曲接口会返回空数据。这里收集全部候选，调用方逐个尝试。
const getPlayingSongIdCandidates = () => {
	const playingSong = getPlayingSong();
	const rawCandidates = [
		playingSong?.id,
		playingSong?.data?.id,
		playingSong?.curTrack?.id,
		playingSong?.resourceTrackId,
		playingSong?.originFromTrack?.lrcid,
		playingSong?.originFromTrack?.track?.tid,
	];
	const ids = [];
	for (const candidate of rawCandidates) {
		const normalized = normalizeString(candidate);
		if (/^\d+$/.test(normalized) && !ids.includes(normalized)) {
			ids.push(normalized);
		}
	}
	return ids;
};

export const resolveAvailableAudioQualities = async (songId) => {
	const fallbackTiers = getAvailableAudioQualities();
	// 优先实时读取播放状态里的歌曲 ID；外部传入的 ID（可能来自 audioplayer 事件）放最后兜底
	const candidateIds = getPlayingSongIdCandidates();
	const passedId = normalizeString(songId);
	if (/^\d+$/.test(passedId) && !candidateIds.includes(passedId)) {
		candidateIds.push(passedId);
	}

	// 多数据源并集：任何一路漏档（如旧逻辑漏掉臻音全景声）都不影响最终结果
	const codes = new Set();
	for (const candidateId of candidateIds) {
		// privilege 接口：flag 位 / chargeInfoList / maxbr（与原生音质弹窗同源）
		try {
			const privilege = await fetchSongPrivilegeBySongId(candidateId);
			for (const code of getQualityCodesFromPrivilege(privilege)) {
				codes.add(code);
			}
		} catch (error) {
			console.debug('[RNP] 获取歌曲音质档位失败', error);
		}
		// 歌曲各档位资源：已知字段名 + 未知字段按 br 匹配
		try {
			const resources = await fetchSongQualityResourcesBySongId(candidateId);
			for (const code of getQualityCodesFromResources(resources)) {
				codes.add(code);
			}
		} catch (error) {
			console.debug('[RNP] 获取歌曲音质资源失败', error);
		}
	}
	if (codes.size === 0) {
		return fallbackTiers;
	}
	return NCM_QUALITY_TIERS.filter((tier) => codes.has(tier.code));
};

export const getCurrentAudioQualityCode = () => {
	const playingSong = getPlayingSong();
	const envSound = normalizeString(playingSong?.resourcePlayingEnvSound).toLowerCase();
	// 客户端试听入口会把 vivid 当 envSound 派发，两种都兜底
	if (envSound === 'dolby') {
		return 2999;
	}
	if (envSound === 'vivid') {
		return 6999;
	}
	const code = Number(playingSong?.resourcePlayingQuality);
	return Number.isFinite(code) ? code : 0;
};

export const getHostVipInfo = () => {
	const host = getNCMStore()?.getState?.()?.host ?? {};
	return {
		isLoggedIn: Boolean(host.uid) && !host.isAnonymous,
		isVip: Boolean(host.isVinylVip || host.isMusicPackage || host.isPlusVip),
		isPlusVip: Boolean(host.isPlusVip),
	};
};

export const isQualityTierLocked = (tier, vipInfo = getHostVipInfo()) => {
	if (!vipInfo.isLoggedIn) {
		return tier.code > 320;
	}
	if (tier.vipType === 'svip') {
		return !vipInfo.isPlusVip;
	}
	if (tier.vipType === 'vip') {
		return !vipInfo.isVip;
	}
	return false;
};

// 直切音质：与原生点击路径一致，先持久化设置再派发 playing/switchQuality
export const setAudioQuality = (tier, currentSeconds = 0) => {
	dispatchNCMAction({
		type: 'setting/updateQuantity',
		payload: { listenReg: tier.code, listen: tier.code },
	});
	return dispatchNCMAction({
		type: 'playing/switchQuality',
		payload: {
			quality: { quality: tier.code, type: tier.type },
			current: Math.max(0, Number(currentSeconds) || 0),
			triggerScene: 'miniBar',
		},
	});
};

export const getCurrentPlayMode = () => {
	const modeFromButton = getPlayModeFromDescriptor(getElementDescriptor(getPlayModeButton()));
	if (modeFromButton) {
		return modeFromButton;
	}

	try {
		const setting = JSON.parse(localStorage.getItem('NM_SETTING_PLAYER') || '{}');
		if (setting?.mode2) {
			return PLAY_MODES.AI;
		}

		switch (normalizeString(setting?.mode).toLowerCase()) {
			case 'playonce':
			case 'once':
			case 'sequence':
				return PLAY_MODES.ORDER;
			case 'playorder':
			case 'order':
			case 'loop':
			case 'repeat':
			case 'listloop':
				return PLAY_MODES.REPEAT;
			case 'playcycle':
			case 'singleloop':
			case 'single':
			case 'one':
			case 'repeatone':
				return PLAY_MODES.ONE;
			case 'playrandom':
			case 'random':
			case 'shuffle':
				return PLAY_MODES.RANDOM;
			default:
				break;
		}
	} catch (error) {
		console.debug('Failed to read NM_SETTING_PLAYER.mode', error);
	}

	return PLAY_MODES.ONE;
};

const getButtonBooleanState = (button) => {
	for (const element of [button, ...Array.from(button?.querySelectorAll?.('*') ?? [])]) {
		const pressed = normalizeString(
			element?.getAttribute?.('aria-pressed')
			?? element?.getAttribute?.('data-active')
			?? element?.getAttribute?.('data-checked')
		).toLowerCase();
		if (['true', 'checked', 'selected', 'active', 'on'].includes(pressed)) {
			return true;
		}
		if (['false', 'unchecked', 'unselected', 'inactive', 'off'].includes(pressed)) {
			return false;
		}
	}
	return null;
};

export const isCurrentSongLiked = () => {
	const legacyButton = document.querySelector(LEGACY_FAVORITE_BUTTON_SELECTOR);
	if (legacyButton?.classList?.contains('loved')) {
		return true;
	}

	const favoriteButton = getFavoriteButton();
	const booleanState = getButtonBooleanState(favoriteButton);
	if (booleanState !== null) {
		return booleanState;
	}
	const descriptor = getElementDescriptor(favoriteButton);
	if (/\b(loved|liked|selected|checked)\b|z-sel/.test(descriptor)) {
		return true;
	}

	const stateText = [
		favoriteButton?.querySelector?.('span > span')?.getAttribute?.('title'),
		favoriteButton?.querySelector?.('span > span')?.getAttribute?.('aria-label'),
		favoriteButton?.getAttribute?.('aria-label'),
		favoriteButton?.getAttribute?.('title'),
		favoriteButton?.textContent,
	].join(' ').trim();
	const normalizedStateText = stateText.toLowerCase();

	if (/unlike|liked|loved|remove\s+(from\s+)?favou?rite/.test(normalizedStateText) || /\u53d6\u6d88.*(\u559c\u6b22|\u6536\u85cf)/.test(stateText)) {
		return true;
	}
	if (/like|favou?rite/.test(normalizedStateText) || stateText.trim().startsWith('\u559c\u6b22') || stateText.trim().startsWith('\u6536\u85cf')) {
		return false;
	}

	return false;
};

const dispatchRegisteredEvent = (eventName, args) => {
	for (const callback of registeredCallbacks.get(eventName) ?? []) {
		try {
			callback(...args);
		} catch (error) {
			console.warn(`Failed to handle ${eventName}`, error);
		}
	}
};

export const appendRegisterCall = (name, namespace, callback) => {
	if (typeof channel === 'undefined' || typeof channel.registerCall !== 'function') {
		return callback;
	}

	const eventName = `${namespace}.on${name}`;
	if (!registeredEvents.has(eventName)) {
		registeredEvents.add(eventName);
		channel.registerCall(eventName, (...args) => {
			dispatchRegisteredEvent(eventName, args);
		});
	}

	if (!registeredCallbacks.has(eventName)) {
		registeredCallbacks.set(eventName, new Set());
	}
	registeredCallbacks.get(eventName).add(callback);
	return callback;
};

export const removeRegisterCall = (name, namespace, callback) => {
	if (typeof channel === 'undefined' || typeof channel.registerCall !== 'function') {
		return;
	}

	const eventName = `${namespace}.on${name}`;
	if (!registeredCallbacks.has(eventName)) {
		return;
	}

	registeredCallbacks.get(eventName).delete(callback);
	if (registeredCallbacks.get(eventName).size === 0) {
		registeredCallbacks.delete(eventName);
	}
};
