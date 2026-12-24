import './time-domain-visualizer.scss';
import { appendRegisterCall, getIsPlayingFromPlayStateEvent, isPlayerPlaying, removeRegisterCall } from './ncm-compat.js';
import { useRnpLyricPageOpen } from './rnp-page-state.js';
import { getSetting } from './utils.js';

const useState = React.useState;
const useEffect = React.useEffect;
const useRef = React.useRef;

import {
	fetchNativeAudioData,
	melToFreq,
	computeJsSpectrum,
	isLightModeActive,
	resolveAccentColorRgb,
	drawRoundedBar,
} from './audio-visualizer-core.js';

const WAVE_POINTS = 128;
const MAX_BARS = 128;

export function TimeDomainVisualizer() {
	const canvasRef = useRef(null);
	const pageOpen = useRnpLyricPageOpen();
	const pageOpenRef = useRef(pageOpen);
	const playStateRef = useRef(isPlayerPlaying());
	const [enabled, setEnabled] = useState(() => getSetting('enable-time-domain-visualizer', true));
	const enabledRef = useRef(enabled);
	const [mode, setMode] = useState(() => getSetting('visualizer-mode', 'wave'));
	const modeRef = useRef(mode);

	const visualizerHeightRef = useRef(parseInt(getSetting('visualizer-height', 240)));
	const sensitivityRef = useRef(parseFloat(getSetting('visualizer-sensitivity', 100)) / 100);
	const speedRef = useRef(parseFloat(getSetting('visualizer-speed', 88)) / 100);
	const maxOpacityRef = useRef(parseFloat(getSetting('visualizer-max-opacity', 85)) / 100);
	const updateDimensionsRef = useRef(null);

	const animFrameIdRef = useRef(0);
	const renderLoopRef = useRef(null);

	useEffect(() => {
		pageOpenRef.current = pageOpen;
	}, [pageOpen]);

	useEffect(() => {
		enabledRef.current = enabled;
	}, [enabled]);

	useEffect(() => {
		modeRef.current = mode;
	}, [mode]);

	useEffect(() => {
		const onToggle = (e) => {
			const nextEnabled = typeof e?.detail === 'boolean' ? e.detail : Boolean(getSetting('enable-time-domain-visualizer', true));
			setEnabled(nextEnabled);
		};

		const onModeChange = (e) => {
			const nextMode = typeof e?.detail === 'string' ? e.detail : getSetting('visualizer-mode', 'wave');
			setMode(nextMode);
		};

		const onSensitivityChange = (e) => {
			if (typeof e?.detail === 'number') {
				sensitivityRef.current = e.detail;
			}
		};

		const onSpeedChange = (e) => {
			if (typeof e?.detail === 'number') {
				speedRef.current = e.detail;
			}
		};

		const onMaxOpacityChange = (e) => {
			if (typeof e?.detail === 'number') {
				maxOpacityRef.current = e.detail;
			}
		};

		const onHeightChange = (e) => {
			if (typeof e?.detail === 'number') {
				visualizerHeightRef.current = e.detail;
			} else {
				visualizerHeightRef.current = parseInt(getSetting('visualizer-height', 240));
			}
			requestAnimationFrame(() => {
				updateDimensionsRef.current?.();
			});
		};

		document.addEventListener('rnp-time-domain-visualizer-toggle', onToggle);
		document.addEventListener('rnp-visualizer-mode-change', onModeChange);
		document.addEventListener('rnp-visualizer-sensitivity', onSensitivityChange);
		document.addEventListener('rnp-visualizer-speed', onSpeedChange);
		document.addEventListener('rnp-visualizer-max-opacity', onMaxOpacityChange);
		document.addEventListener('rnp-visualizer-height', onHeightChange);

		return () => {
			document.removeEventListener('rnp-time-domain-visualizer-toggle', onToggle);
			document.removeEventListener('rnp-visualizer-mode-change', onModeChange);
			document.removeEventListener('rnp-visualizer-sensitivity', onSensitivityChange);
			document.removeEventListener('rnp-visualizer-speed', onSpeedChange);
			document.removeEventListener('rnp-visualizer-max-opacity', onMaxOpacityChange);
			document.removeEventListener('rnp-visualizer-height', onHeightChange);
		};
	}, []);

	useEffect(() => {
		const onPlayStateChange = (id, state) => {
			playStateRef.current = getIsPlayingFromPlayStateEvent(state) ?? isPlayerPlaying();
		};

		appendRegisterCall('PlayState', 'audioplayer', onPlayStateChange);
		return () => {
			removeRegisterCall('PlayState', 'audioplayer', onPlayStateChange);
		};
	}, []);

	useEffect(() => {
		const canvas = canvasRef.current;
		if (!canvas) return;

		let dpr = window.devicePixelRatio || 1;
		let width = 0;
		let height = 0;

		const updateDimensions = () => {
			if (!canvas) return;
			const rect = canvas.getBoundingClientRect();
			dpr = window.devicePixelRatio || 1;
			if (rect.width > 0 && rect.height > 0) {
				if (width !== rect.width || height !== rect.height) {
					width = rect.width;
					height = rect.height;
					canvas.width = Math.floor(width * dpr);
					canvas.height = Math.floor(height * dpr);
				}
			}
		};

		updateDimensionsRef.current = updateDimensions;
		updateDimensions();
		window.addEventListener('resize', updateDimensions);

		const onVisibilityOrFocus = () => {
			if (!document.hidden) {
				playStateRef.current = isPlayerPlaying();
				updateDimensions();
			}
		};
		document.addEventListener('visibilitychange', onVisibilityOrFocus);
		window.addEventListener('focus', onVisibilityOrFocus);

		let resizeObserver = null;
		if (typeof ResizeObserver !== 'undefined') {
			resizeObserver = new ResizeObserver(() => updateDimensions());
			resizeObserver.observe(canvas);
		}

		let timeDataArray = null;
		let freqDataArray = null;
		let lastBufferLength = 0;

		const smoothedWave = new Float32Array(WAVE_POINTS);
		const smoothedBars = new Float32Array(MAX_BARS);
		const peakCaps = new Float32Array(MAX_BARS);
		let currentOpacity = 0.0;
		let rollingPeak = 0.5;

		const renderLoop = () => {
			if (!pageOpenRef.current || !enabledRef.current || !canvas) {
				animFrameIdRef.current = 0;
				return;
			}
			animFrameIdRef.current = requestAnimationFrame(renderLoop);

			updateDimensions();

			const ctx = canvas.getContext('2d');
			if (!ctx || width === 0 || height === 0) return;

			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

			// Dynamically adapt bar count based on window/screen width (~22px per column)
			const dynamicBarCount = Math.max(24, Math.min(96, Math.round(width / 22)));

			const isPlayerActive = playStateRef.current || isPlayerPlaying();
			const analyser = window.loadedPlugins?.LibFrontendPlay?.currentAudioAnalyser;
			const audioData = fetchNativeAudioData();
			const nativeWave = audioData?.wave || null;
			let nativeSpectrum = audioData?.spectrum || null;

			if (!nativeSpectrum && nativeWave) {
				nativeSpectrum = computeJsSpectrum(nativeWave, dynamicBarCount);
			}

			// Silence detection
			let maxNativeEnergy = 0;
			if (nativeWave) {
				for (let i = 0; i < nativeWave.length; i++) {
					const abs = Math.abs(nativeWave[i]);
					if (abs > maxNativeEnergy) maxNativeEnergy = abs;
				}
			}
			if (nativeSpectrum) {
				for (let i = 0; i < nativeSpectrum.length; i++) {
					if (nativeSpectrum[i] > maxNativeEnergy) maxNativeEnergy = nativeSpectrum[i];
				}
			}

			let analyserEnergy = 0;
			if (analyser && isPlayerActive) {
				const bufferLength = analyser?.fftSize || 1024;
				if (!timeDataArray || lastBufferLength !== bufferLength) {
					timeDataArray = new Uint8Array(bufferLength);
					freqDataArray = new Uint8Array(analyser.frequencyBinCount);
					lastBufferLength = bufferLength;
				}
				analyser.getByteTimeDomainData(timeDataArray);
				analyser.getByteFrequencyData(freqDataArray);

				let diffSum = 0;
				for (let i = 0; i < bufferLength; i += 8) {
					diffSum += Math.abs(timeDataArray[i] - 128);
				}
				analyserEnergy = diffSum / (bufferLength / 8);
			}

			const hasRealSound = maxNativeEnergy > 0.005 || (isPlayerActive && analyserEnergy > 2.0);

			// Ultra-Smooth Transition (极慢优雅淡入淡出)
			const targetMaxOpacity = Math.max(0.05, Math.min(1.0, maxOpacityRef.current || 0.85));
			const fadeInSpeed = 0.025;
			const fadeOutSpeed = 0.012;

			if (hasRealSound) {
				currentOpacity = Math.min(targetMaxOpacity, currentOpacity + fadeInSpeed);
			} else {
				currentOpacity = Math.max(0.0, currentOpacity - fadeOutSpeed);
			}

			const sensitivity = Math.max(0.1, Math.min(3.5, sensitivityRef.current ?? 1.0));
			const rawSpeed = Math.max(0.80, Math.min(1.0, speedRef.current ?? 0.88));
			const vHeight = Math.max(20, Math.min(height, visualizerHeightRef.current ?? 240));

			// 80~100 (20档) 专属慢速丝滑调优曲线
			const t = (rawSpeed - 0.80) / 0.20; // 0.0 ~ 1.0
			const attackFactor = 0.42 - t * 0.36; // 0.42 (80档) -> 0.06 (100档)
			const decayFactor = 0.86 + t * 0.125; // 0.86 (80档) -> 0.985 (100档)
			const peakDropSpeed = 0.0032 - t * 0.0025; // 0.0032 (80档) -> 0.0007 (100档)

			// Balanced AGC with user Sensitivity
			if (hasRealSound) {
				const currentPeak = Math.max(maxNativeEnergy, analyserEnergy / 40.0);
				if (currentPeak > 0.02) {
					rollingPeak = rollingPeak * 0.996 + currentPeak * 0.004;
				}
			}
			const normalizedPeak = Math.max(0.25, Math.min(1.0, rollingPeak));
			const autoGain = Math.max(0.75, Math.min(1.3, 0.55 / normalizedPeak));
			const totalGain = autoGain * sensitivity;

			// 1. Waveform Buffer Easing (时域波形：最默认标准原生计算，原汁原味)
			for (let i = 0; i < WAVE_POINTS; i++) {
				let targetSample = 0.0;
				if (hasRealSound) {
					if (nativeWave && nativeWave.length > 0) {
						targetSample = (nativeWave[i] || 0.0) * autoGain;
					} else if (analyser && timeDataArray) {
						const step = lastBufferLength / WAVE_POINTS;
						const rawVal = timeDataArray[Math.floor(i * step)];
						targetSample = ((rawVal - 128) / 128.0) * autoGain;
					}
				}
				smoothedWave[i] = smoothedWave[i] * 0.68 + targetSample * 0.32;
			}

			// 2. Realtime_PyAudio_FFT Dynamic Resampled FilterBank & ExpSmoother
			for (let i = 0; i < dynamicBarCount; i++) {
				let targetVal = 0.0;
				if (hasRealSound) {
					const frac = i / Math.max(1, dynamicBarCount - 1);
					if (nativeSpectrum && nativeSpectrum.length > 0) {
						const specIdx = frac * (nativeSpectrum.length - 1);
						const idx0 = Math.floor(specIdx);
						const idx1 = Math.min(nativeSpectrum.length - 1, idx0 + 1);
						const weight = specIdx - idx0;
						const interpolated = nativeSpectrum[idx0] * (1 - weight) + nativeSpectrum[idx1] * weight;
						targetVal = (interpolated || 0.0) * totalGain;
					} else if (analyser && freqDataArray) {
						const minMel = 47.27;
						const maxMel = 3574.6;
						const mel = minMel + frac * (maxMel - minMel);
						const freq = melToFreq(mel);
						const k = (freq / 24000.0) * (freqDataArray.length - 1);
						const k0 = Math.max(0, Math.min(freqDataArray.length - 1, Math.floor(k)));
						const k1 = Math.min(freqDataArray.length - 1, k0 + 1);
						const t = k - k0;
						const interp = (freqDataArray[k0] || 0) * (1 - t) + (freqDataArray[k1] || 0) * t;
						targetVal = (interp / 255.0) * totalGain;
					}
				}

				// Asymmetric attack/decay
				if (targetVal > smoothedBars[i]) {
					smoothedBars[i] = smoothedBars[i] * (1.0 - attackFactor) + targetVal * attackFactor;
				} else {
					smoothedBars[i] = smoothedBars[i] * decayFactor;
				}

				// Peak Cap Falling (优雅慢速悬停缓降)
				if (smoothedBars[i] >= peakCaps[i]) {
					peakCaps[i] = smoothedBars[i];
				} else {
					peakCaps[i] = Math.max(0.0, peakCaps[i] - peakDropSpeed);
				}
			}

			// Clear canvas when quiet
			if (currentOpacity <= 0.001) {
				ctx.clearRect(0, 0, width, height);
				for (let i = 0; i < WAVE_POINTS; i++) smoothedWave[i] = 0.0;
				for (let i = 0; i < MAX_BARS; i++) {
					smoothedBars[i] = 0.0;
					peakCaps[i] = 0.0;
				}
				return;
			}

			ctx.clearRect(0, 0, width, height);

			const rgb = resolveAccentColorRgb(canvas);
			const currentMode = modeRef.current;

			ctx.save();
			ctx.globalAlpha = currentOpacity;

			if (currentMode === 'spectrum') {
				// === Mode 2: Solid Column Spectrum (纯色自适应柱状频谱) ===
				const totalBars = dynamicBarCount;
				const barSpacing = width / totalBars;
				const barWidth = Math.max(3, barSpacing * 0.68);

				ctx.fillStyle = `rgba(${rgb}, 0.88)`;

				for (let i = 0; i < totalBars; i++) {
					const val = smoothedBars[i];
					const barH = Math.max(3, Math.min(height - 4, val * vHeight));
					const x = i * barSpacing + (barSpacing - barWidth) / 2;
					const y = height - barH;

					drawRoundedBar(ctx, x, y, barWidth, barH, 2.5);

					// Peak cap
					const capH = Math.max(3, Math.min(height - 4, peakCaps[i] * vHeight));
					const capY = height - capH - 3.5;
					ctx.fillStyle = `rgba(${rgb}, 1.0)`;
					ctx.fillRect(x, capY, barWidth, 2.0);
					ctx.fillStyle = `rgba(${rgb}, 0.88)`;
				}
			} else if (currentMode === 'curve-spectrum') {
				// === Mode 3: Organic Smooth Mountain Peak Spectrum (平滑波峰) ===
				const totalBars = dynamicBarCount;
				const filteredPoints = [];
				for (let i = 0; i < totalBars; i++) {
					const prev = smoothedBars[Math.max(0, i - 1)];
					const curr = smoothedBars[i];
					const next = smoothedBars[Math.min(totalBars - 1, i + 1)];
					const smoothed = prev * 0.22 + curr * 0.56 + next * 0.22;

					const peakH = Math.max(2, Math.min(height - 4, smoothed * vHeight));
					const x = (i / Math.max(1, totalBars - 1)) * width;
					const y = height - peakH;
					filteredPoints.push({ x, y });
				}

				if (filteredPoints.length >= 2) {
					// Area fill
					ctx.beginPath();
					ctx.moveTo(filteredPoints[0].x, filteredPoints[0].y);
					for (let i = 0; i < filteredPoints.length - 1; i++) {
						const curr = filteredPoints[i];
						const next = filteredPoints[i + 1];
						const midX = (curr.x + next.x) / 2;
						const midY = (curr.y + next.y) / 2;
						ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
					}
					const lastPoint = filteredPoints[filteredPoints.length - 1];
					ctx.lineTo(lastPoint.x, lastPoint.y);
					ctx.lineTo(width, height);
					ctx.lineTo(0, height);
					ctx.closePath();

					const fillGradient = ctx.createLinearGradient(0, Math.max(0, height - vHeight), 0, height);
					fillGradient.addColorStop(0, `rgba(${rgb}, 0.26)`);
					fillGradient.addColorStop(1, `rgba(${rgb}, 0.0)`);
					ctx.fillStyle = fillGradient;
					ctx.fill();

					// Smooth curve stroke
					ctx.beginPath();
					ctx.moveTo(filteredPoints[0].x, filteredPoints[0].y);
					for (let i = 0; i < filteredPoints.length - 1; i++) {
						const curr = filteredPoints[i];
						const next = filteredPoints[i + 1];
						const midX = (curr.x + next.x) / 2;
						const midY = (curr.y + next.y) / 2;
						ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
					}
					ctx.lineTo(lastPoint.x, lastPoint.y);
					ctx.strokeStyle = `rgba(${rgb}, 0.92)`;
					ctx.lineWidth = 2.5;
					ctx.lineCap = 'round';
					ctx.lineJoin = 'round';
					ctx.shadowColor = `rgba(${rgb}, 0.5)`;
					ctx.shadowBlur = 6;
					ctx.stroke();
				}
			} else {
				// === Mode 1: Time-Domain Waveform (时域波形) ===
				// 1. 基准线位置：由【频谱高度】决定离底部的 Y 轴距离 (上下平移位置)
				const centerY = Math.max(20, Math.min(height - 20, height - vHeight));
				// 2. 振幅大小：固定恒定常数，原汁原味，不随频谱高度改变
				const maxAmplitude = 65.0;
				const points = [];

				for (let i = 0; i < WAVE_POINTS; i++) {
					const x = (i / (WAVE_POINTS - 1)) * width;
					const y = centerY + Math.tanh(smoothedWave[i]) * maxAmplitude;
					points.push({ x, y });
				}

				if (points.length >= 2) {
					ctx.beginPath();
					ctx.moveTo(points[0].x, points[0].y);
					for (let i = 0; i < points.length - 1; i++) {
						const curr = points[i];
						const next = points[i + 1];
						const midX = (curr.x + next.x) / 2;
						const midY = (curr.y + next.y) / 2;
						ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
					}
					const lastPoint = points[points.length - 1];
					ctx.lineTo(lastPoint.x, lastPoint.y);
					ctx.lineTo(width, height);
					ctx.lineTo(0, height);
					ctx.closePath();

					const fillGradient = ctx.createLinearGradient(0, Math.max(0, centerY - maxAmplitude), 0, height);
					fillGradient.addColorStop(0, `rgba(${rgb}, 0.20)`);
					fillGradient.addColorStop(1, `rgba(${rgb}, 0.0)`);
					ctx.fillStyle = fillGradient;
					ctx.fill();

					ctx.beginPath();
					ctx.moveTo(points[0].x, points[0].y);
					for (let i = 0; i < points.length - 1; i++) {
						const curr = points[i];
						const next = points[i + 1];
						const midX = (curr.x + next.x) / 2;
						const midY = (curr.y + next.y) / 2;
						ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
					}
					ctx.lineTo(lastPoint.x, lastPoint.y);

					ctx.strokeStyle = `rgba(${rgb}, 0.90)`;
					ctx.lineWidth = 2.5;
					ctx.lineCap = 'round';
					ctx.lineJoin = 'round';
					ctx.shadowColor = `rgba(${rgb}, 0.5)`;
					ctx.shadowBlur = 6;
					ctx.stroke();
				}
			}

			ctx.restore();
		};

		renderLoopRef.current = renderLoop;
		if (pageOpenRef.current && enabledRef.current) {
			animFrameIdRef.current = requestAnimationFrame(renderLoop);
		}

		return () => {
			window.removeEventListener('resize', updateDimensions);
			document.removeEventListener('visibilitychange', onVisibilityOrFocus);
			window.removeEventListener('focus', onVisibilityOrFocus);
			if (resizeObserver) resizeObserver.disconnect();
			if (animFrameIdRef.current) {
				cancelAnimationFrame(animFrameIdRef.current);
			}
		};
	}, []);

	useEffect(() => {
		if (!pageOpen || !enabled || !renderLoopRef.current || animFrameIdRef.current) {
			return;
		}

		animFrameIdRef.current = requestAnimationFrame(renderLoopRef.current);
		return () => {
			if (animFrameIdRef.current) {
				cancelAnimationFrame(animFrameIdRef.current);
				animFrameIdRef.current = 0;
			}
		};
	}, [pageOpen, enabled]);

	return (
		<div className="rnp-time-domain-visualizer-host">
			<canvas ref={canvasRef} className="rnp-time-domain-visualizer-canvas" />
		</div>
	);
}
