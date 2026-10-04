// Audio Visualizer Core - Native WASAPI & Web Audio FFT / Mel FilterBank & Bass Engine

export const fetchNativeAudioData = () => {
	try {
		if (typeof betterncm_native !== 'undefined') {
			if (typeof betterncm_native?.native_plugin?.call === 'function') {
				try {
					const jsonStr = betterncm_native.native_plugin.call('rnp_get_audio_data', []);
					if (typeof jsonStr === 'string' && jsonStr.startsWith('{')) {
						return JSON.parse(jsonStr);
					}
				} catch (e) {}

				try {
					const res = betterncm_native.native_plugin.call('rnp_get_waveform_data', []);
					if (typeof res === 'string' && res.length > 0) {
						return { wave: res.split(',').map(Number), spectrum: null };
					}
				} catch (e) {}
			}
			if (typeof betterncm_native?.call === 'function') {
				try {
					const jsonStr = betterncm_native.call('rnp_get_audio_data', []);
					if (typeof jsonStr === 'string' && jsonStr.startsWith('{')) {
						return JSON.parse(jsonStr);
					}
				} catch (e) {}

				try {
					const res = betterncm_native.call('rnp_get_waveform_data', []);
					if (typeof res === 'string' && res.length > 0) {
						return { wave: res.split(',').map(Number), spectrum: null };
					}
				} catch (e) {}
			}
		}
		if (typeof betterncm !== 'undefined') {
			if (typeof betterncm?.native_plugin?.call === 'function') {
				try {
					const jsonStr = betterncm.native_plugin.call('rnp_get_audio_data', []);
					if (typeof jsonStr === 'string' && jsonStr.startsWith('{')) {
						return JSON.parse(jsonStr);
					}
				} catch (e) {}

				try {
					const res = betterncm.native_plugin.call('rnp_get_waveform_data', []);
					if (typeof res === 'string' && res.length > 0) {
						return { wave: res.split(',').map(Number), spectrum: null };
					}
				} catch (e) {}
			}
		}
	} catch (e) {
		console.warn('[RNP Visualizer] Audio fetch error:', e);
	}
	return null;
};

export const melToFreq = (mel) => 700.0 * (Math.pow(10.0, mel / 2595.0) - 1.0);
export const freqToMel = (freq) => 2595.0 * Math.log10(1.0 + freq / 700.0);

// CAVA-inspired Mel FilterBank & Decibel Power Analyzer in JS
export const computeJsSpectrum = (waveArray, barCount = 48) => {
	if (!waveArray || waveArray.length < 16) return null;
	const N = waveArray.length;
	const spectrum = new Float32Array(barCount);
	const rawBands = new Float32Array(barCount);

	const minFreq = 30.0;
	const maxFreq = 16000.0;
	const minMel = freqToMel(minFreq);
	const maxMel = freqToMel(maxFreq);

	// 1. Calculate continuous Mel bands
	for (let b = 0; b < barCount; b++) {
		const frac = b / Math.max(1, barCount - 1);
		const mel = minMel + frac * (maxMel - minMel);
		const freq = melToFreq(mel);
		const k = (freq / 48000.0) * N;

		let real = 0;
		let imag = 0;
		const angleStep = (2 * Math.PI * k) / N;

		for (let n = 0; n < N; n++) {
			const window = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (N - 1)));
			const val = (waveArray[n] || 0) * window;
			const angle = angleStep * n;
			real += val * Math.cos(angle);
			imag -= val * Math.sin(angle);
		}

		let rawMag = Math.sqrt(real * real + imag * imag) / (N / 4.0);
		rawBands[b] = rawMag;
	}

	// 2. Spatial Neighbor Smoothing
	const smoothBands = new Float32Array(barCount);
	for (let b = 0; b < barCount; b++) {
		const prev = rawBands[Math.max(0, b - 1)];
		const curr = rawBands[b];
		const next = rawBands[Math.min(barCount - 1, b + 1)];
		smoothBands[b] = prev * 0.18 + curr * 0.64 + next * 0.18;
	}

	// 3. Psychoacoustic Equal-Loudness Tilt & Decibel Compression
	for (let b = 0; b < barCount; b++) {
		const tilt = 1.0 + 2.4 * Math.pow(b / barCount, 1.15);
		const db = 20.0 * Math.log10(smoothBands[b] * tilt * 2.2 + 1e-4);
		let val = (db + 48.0) / 48.0;
		val = Math.max(0.0, Math.min(1.0, val));
		val = Math.pow(val, 1.45);
		spectrum[b] = val;
	}

	return spectrum;
};

// Extract general Bass / Low-frequency energy
export const extractBassEnergy = (audioData, analyser, analyserFreqData) => {
	let subBass = 0.0;
	let punchBass = 0.0;
	let overallEnergy = 0.0;
	let hasSignal = false;

	const nativeSpectrum = audioData?.spectrum;
	const nativeWave = audioData?.wave;

	if (nativeSpectrum && nativeSpectrum.length >= 12) {
		let subSum = 0;
		for (let i = 0; i <= 4; i++) {
			subSum += (nativeSpectrum[i] || 0) * (1.3 - i * 0.06);
		}
		subBass = subSum / 5.5;

		let punchSum = 0;
		for (let i = 5; i <= 11; i++) {
			punchSum += (nativeSpectrum[i] || 0) * (1.0 - (i - 5) * 0.05);
		}
		punchBass = punchSum / 5.8;

		let totalSum = 0;
		const evalLen = Math.min(48, nativeSpectrum.length);
		for (let i = 0; i < evalLen; i++) {
			totalSum += nativeSpectrum[i] || 0;
		}
		overallEnergy = totalSum / evalLen;
		hasSignal = subBass > 0.005 || punchBass > 0.005 || overallEnergy > 0.005;
	} else if (nativeWave && nativeWave.length >= 16) {
		const spec = computeJsSpectrum(nativeWave, 32);
		if (spec) {
			subBass = ((spec[0] || 0) * 1.3 + (spec[1] || 0) * 1.2 + (spec[2] || 0) * 1.0) / 3.5;
			punchBass = ((spec[3] || 0) * 1.0 + (spec[4] || 0) * 0.9 + (spec[5] || 0) * 0.7) / 2.6;
			overallEnergy = (subBass + punchBass) / 2;
			hasSignal = subBass > 0.005 || punchBass > 0.005;
		}
	} else if (analyser && analyserFreqData) {
		const subSum = ((analyserFreqData[0] || 0) * 1.3 + (analyserFreqData[1] || 0) * 1.2 + (analyserFreqData[2] || 0) * 1.0) / 255.0;
		subBass = subSum / 3.5;

		const punchSum = ((analyserFreqData[3] || 0) * 1.1 + (analyserFreqData[4] || 0) * 0.9 + (analyserFreqData[5] || 0) * 0.7 + (analyserFreqData[6] || 0) * 0.5) / 255.0;
		punchBass = punchSum / 3.2;

		let totalSum = 0;
		const evalLen = Math.min(32, analyserFreqData.length);
		for (let i = 0; i < evalLen; i++) {
			totalSum += (analyserFreqData[i] || 0) / 255.0;
		}
		overallEnergy = totalSum / evalLen;
		hasSignal = subBass > 0.01 || punchBass > 0.01 || overallEnergy > 0.01;
	}

	const rawBass = subBass * 0.65 + punchBass * 0.35;
	return {
		rawBass: Math.max(0.0, Math.min(1.5, rawBass)),
		subBass: Math.max(0.0, Math.min(1.5, subBass)),
		punchBass: Math.max(0.0, Math.min(1.5, punchBass)),
		overallEnergy: Math.max(0.0, Math.min(1.5, overallEnergy)),
		hasSignal,
	};
};

// Extract strictly deep Sub-Bass (极低频 < 65Hz: 30Hz ~ 60Hz 纯超重低音 / Subwoofer rumble)
export const extractDeepSubBassEnergy = (audioData, analyser, analyserFreqData) => {
	let deepSubBass = 0.0;
	let hasSignal = false;

	const nativeSpectrum = audioData?.spectrum;
	const nativeWave = audioData?.wave;

	if (nativeSpectrum && nativeSpectrum.length >= 4) {
		// Mel spectrum (96 bars):
		// Bar 0: ~30Hz, Bar 1: ~42Hz, Bar 2: ~55Hz, Bar 3: ~69Hz
		const s0 = nativeSpectrum[0] || 0;
		const s1 = nativeSpectrum[1] || 0;
		const s2 = nativeSpectrum[2] || 0;
		const s3 = nativeSpectrum[3] || 0;

		deepSubBass = (s0 * 2.2 + s1 * 1.7 + s2 * 1.0 + s3 * 0.4) / 3.2;
		hasSignal = deepSubBass > 0.002;
	} else if (nativeWave && nativeWave.length >= 16) {
		const spec = computeJsSpectrum(nativeWave, 32);
		if (spec) {
			deepSubBass = ((spec[0] || 0) * 1.8 + (spec[1] || 0) * 1.0) / 2.0;
			hasSignal = deepSubBass > 0.003;
		}
	} else if (analyser && analyserFreqData) {
		// Bin 0: 0 ~ 43Hz, Bin 1: 43 ~ 86Hz
		const b0 = analyserFreqData[0] || 0;
		const b1 = analyserFreqData[1] || 0;
		deepSubBass = (b0 * 2.0 + b1 * 0.9) / (2.0 * 255.0);
		hasSignal = deepSubBass > 0.004;
	}

	return {
		deepSubBass: Math.max(0.0, Math.min(2.5, deepSubBass)),
		hasSignal,
	};
};

// Check if currently in Light Mode
export const isLightModeActive = () => {
	const body = document.body;
	if (!body) return false;
	if (body.classList.contains('rnp-light')) return true;
	if (body.classList.contains('rnp-auto') && body.classList.contains('rnp-system-light')) return true;
	return false;
};

// Accurate Material You Theme Color Resolution for both Dark & Light Modes
export const resolveAccentColorRgb = (element) => {
	try {
		const isLight = isLightModeActive();
		const viewDom = document.querySelector('#rnp-view') || element || document.body;
		const viewStyle = getComputedStyle(viewDom);
		const bodyStyle = getComputedStyle(document.body);

		const currentRgb = viewStyle.getPropertyValue('--rnp-accent-color-rgb').trim();
		if (currentRgb && /^\d+[\s,]+\d+[\s,]+\d+$/.test(currentRgb)) {
			return currentRgb;
		}

		const modeVar = isLight ? '--rnp-accent-color-light-rgb' : '--rnp-accent-color-dark-rgb';
		const modeShade = isLight ? '--rnp-accent-color-shade-2-light-rgb' : '--rnp-accent-color-shade-2-dark-rgb';

		const val1 = viewStyle.getPropertyValue(modeVar).trim() || bodyStyle.getPropertyValue(modeVar).trim();
		if (val1 && /^\d+[\s,]+\d+[\s,]+\d+$/.test(val1)) {
			return val1;
		}

		const val2 = viewStyle.getPropertyValue(modeShade).trim() || bodyStyle.getPropertyValue(modeShade).trim();
		if (val2 && /^\d+[\s,]+\d+[\s,]+\d+$/.test(val2)) {
			return val2;
		}

		return isLight ? '35, 35, 35' : '240, 240, 240';
	} catch (e) {}
	return '240, 240, 240';
};

// Safe rounded rectangle drawing compatible with all Chromium / CEF versions
export const drawRoundedBar = (ctx, x, y, w, h, r) => {
	if (h <= 0 || w <= 0) return;
	const radius = Math.min(r, w / 2, h / 2);
	ctx.beginPath();
	ctx.moveTo(x, y + radius);
	ctx.arcTo(x, y, x + radius, y, radius);
	ctx.arcTo(x + w, y, x + w, y + radius, radius);
	ctx.lineTo(x + w, y + h);
	ctx.lineTo(x, y + h);
	ctx.closePath();
	ctx.fill();
};
