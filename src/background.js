import './background.scss';
import { getGradientFromPalette } from './color-utils';
import { appendRegisterCall, getIsPlayingFromPlayStateEvent, isPlayerPlaying, removeRegisterCall } from './ncm-compat.js';
import { useRnpLyricPageOpen } from './rnp-page-state.js';
import { getSetting } from './utils.js';
import { fetchNativeAudioData, extractDeepSubBassEnergy } from './audio-visualizer-core.js';
import ColorThief from 'colorthief';

const useState = React.useState;
const useEffect = React.useEffect;
const useRef = React.useRef;

const colorThief = new ColorThief();

export function Background(props) {
	const [type, setType] = useState(props.type ?? 'blur'); // blur, gradient, fluid, solid, none
	const [url, setUrl] = useState('');
	const [staticFluid, setStaticFluid] = useState(() => getSetting('static-fluid', false));
	const image = props.image;

	useEffect(() => {
		const observer = new MutationObserver(() => {
			if (image.src === url) return;
			if (image.complete) {
				setUrl(image.src);
			}
		});
		observer.observe(image, { attributes: true, attributeFilter: ['src'] });
		const onload = () => {
			setUrl(image.src);
		};
		image.addEventListener('load', onload);
		return () => {
			observer.disconnect();
			image.removeEventListener('load', onload);
		};
	}, [image]);

	useEffect(() => {
		const onTypeChange = (e) => {
			setType(e.detail.type ?? 'blur');
		};
		const onStaticFluidChange = (e) => {
			setStaticFluid(e.detail ?? false);
		};

		document.addEventListener('rnp-background-type', onTypeChange);
		document.addEventListener('rnp-static-fluid', onStaticFluidChange);

		return () => {
			document.removeEventListener('rnp-background-type', onTypeChange);
			document.removeEventListener('rnp-static-fluid', onStaticFluidChange);
		};
	}, []);

	return (
		<>
			{type === 'blur' && (
				<BlurBackground url={url} />
			)}
			{type === 'gradient' && (
				<GradientBackground url={url} />
			)}
			{type === 'fluid' && (
				<FluidBackground url={url} static={staticFluid} />
			)}
			{type === 'solid' && (
				<SolidBackground />
			)}
			{type === 'none' && (
				<>
					<div className="rnp-background-none"></div>
					<style>
						{`
							body.mq-playing .g-single {
								background: transparent !important;
							}
							body.mq-playing .g-sd,
							body.mq-playing .g-mn {
								opacity: 0;
							}
						`}
					</style>
				</>
			)}
		</>
	);
}

function BlurBackground(props) {
	const [urlA, setUrlA] = useState(props.url || '');
	const [urlB, setUrlB] = useState(props.url || '');
	const [activeLayer, setActiveLayer] = useState('A');
	const activeLayerRef = useRef('A');
	const isFirstLoad = useRef(true);

	useEffect(() => {
		if (!props.url) return;
		if (isFirstLoad.current) {
			setUrlA(props.url);
			setUrlB(props.url);
			setActiveLayer('A');
			activeLayerRef.current = 'A';
			isFirstLoad.current = false;
			return;
		}
		if (activeLayerRef.current === 'A') {
			setUrlB(props.url);
			setActiveLayer('B');
			activeLayerRef.current = 'B';
		} else {
			setUrlA(props.url);
			setActiveLayer('A');
			activeLayerRef.current = 'A';
		}
	}, [props.url]);

	return (
		<div className="rnp-background-blur">
			<div
				className="rnp-blur-layer"
				style={{
					backgroundImage: urlA ? `url(${urlA})` : undefined,
					opacity: activeLayer === 'A' ? 1 : 0,
				}}
			/>
			<div
				className="rnp-blur-layer"
				style={{
					backgroundImage: urlB ? `url(${urlB})` : undefined,
					opacity: activeLayer === 'B' ? 1 : 0,
				}}
			/>
		</div>
	);
}

function GradientBackground(props) {
	const [gradientA, setGradientA] = useState('linear-gradient(-45deg, #666, #fff)');
	const [gradientB, setGradientB] = useState('linear-gradient(-45deg, #666, #fff)');
	const [activeLayer, setActiveLayer] = useState('A');
	const activeLayerRef = useRef('A');
	const isFirstLoad = useRef(true);

	useEffect(() => {
		if (!props.url) return;
		const image = new Image();
		image.crossOrigin = 'Anonymous';
		image.onload = () => {
			const palette = colorThief.getPalette(image);
			const nextGrad = getGradientFromPalette(palette);
			if (isFirstLoad.current) {
				setGradientA(nextGrad);
				setGradientB(nextGrad);
				setActiveLayer('A');
				activeLayerRef.current = 'A';
				isFirstLoad.current = false;
				return;
			}
			if (activeLayerRef.current === 'A') {
				setGradientB(nextGrad);
				setActiveLayer('B');
				activeLayerRef.current = 'B';
			} else {
				setGradientA(nextGrad);
				setActiveLayer('A');
				activeLayerRef.current = 'A';
			}
		};
		image.src = props.url;
	}, [props.url]);

	return (
		<div className="rnp-background-gradient">
			<div
				className="rnp-gradient-layer"
				style={{
					backgroundImage: gradientA,
					opacity: activeLayer === 'A' ? 1 : 0,
				}}
			/>
			<div
				className="rnp-gradient-layer"
				style={{
					backgroundImage: gradientB,
					opacity: activeLayer === 'B' ? 1 : 0,
				}}
			/>
		</div>
	);
}

function FluidBackground(props) {
	const [canvas1A, canvas2A, canvas3A, canvas4A] = [useRef(), useRef(), useRef(), useRef()];
	const [canvas1B, canvas2B, canvas3B, canvas4B] = [useRef(), useRef(), useRef(), useRef()];
	const [activeSet, setActiveSet] = useState('A');
	const activeSetRef = useRef('A');
	const isFirstLoad = useRef(true);

	const feTurbulence = useRef();
	const feDisplacementMap = useRef();
	const fluidContainer = useRef();
	const motionWrapper = useRef();
	const staticFluidStyleRef = useRef();

	const pageOpen = useRnpLyricPageOpen();
	const pageOpenRef = useRef(pageOpen);
	const playState = useRef(isPlayerPlaying());

	const [audioReactive, setAudioReactive] = useState(() => getSetting('fluid-audio-reactive', true));
	const audioReactiveRef = useRef(audioReactive);
	const sensitivityRef = useRef(parseFloat(getSetting('fluid-audio-sensitivity', 100)) / 100);

	useEffect(() => {
		pageOpenRef.current = pageOpen;
	}, [pageOpen]);

	useEffect(() => {
		audioReactiveRef.current = audioReactive;
	}, [audioReactive]);

	useEffect(() => {
		const onToggleReactive = (e) => {
			const nextVal = typeof e?.detail === 'boolean' ? e.detail : Boolean(getSetting('fluid-audio-reactive', true));
			setAudioReactive(nextVal);
		};
		const onSensitivityChange = (e) => {
			if (typeof e?.detail === 'number') {
				sensitivityRef.current = e.detail;
			} else {
				sensitivityRef.current = parseFloat(getSetting('fluid-audio-sensitivity', 100)) / 100;
			}
		};

		document.addEventListener('rnp-fluid-audio-reactive', onToggleReactive);
		document.addEventListener('rnp-fluid-audio-sensitivity', onSensitivityChange);

		return () => {
			document.removeEventListener('rnp-fluid-audio-reactive', onToggleReactive);
			document.removeEventListener('rnp-fluid-audio-sensitivity', onSensitivityChange);
		};
	}, []);

	const onPlayStateChange = (id, state) => {
		playState.current = getIsPlayingFromPlayStateEvent(state) ?? isPlayerPlaying();
	};

	useEffect(() => {
		appendRegisterCall('PlayState', 'audioplayer', onPlayStateChange);
		return () => {
			removeRegisterCall('PlayState', 'audioplayer', onPlayStateChange);
		};
	}, []);

	useEffect(() => {
		const allCanvases = [canvas1A, canvas2A, canvas3A, canvas4A, canvas1B, canvas2B, canvas3B, canvas4B];
		allCanvases.forEach((c) => {
			if (c.current) {
				const ctx = c.current.getContext('2d');
				if (ctx) ctx.filter = 'blur(5px)';
			}
		});
	}, []);

	useEffect(() => {
		if (!props.url) return;
		const image = new Image();
		image.crossOrigin = 'Anonymous';
		image.onload = () => {
			const { width, height } = image;
			const targetSet = isFirstLoad.current ? 'A' : (activeSetRef.current === 'A' ? 'B' : 'A');
			const targetCanvases = targetSet === 'A'
				? [canvas1A, canvas2A, canvas3A, canvas4A]
				: [canvas1B, canvas2B, canvas3B, canvas4B];

			targetCanvases[0].current?.getContext('2d')?.drawImage(image, 0, 0, width / 2, height / 2, 0, 0, 100, 100);
			targetCanvases[1].current?.getContext('2d')?.drawImage(image, width / 2, 0, width / 2, height / 2, 0, 0, 100, 100);
			targetCanvases[2].current?.getContext('2d')?.drawImage(image, 0, height / 2, width / 2, height / 2, 0, 0, 100, 100);
			targetCanvases[3].current?.getContext('2d')?.drawImage(image, width / 2, height / 2, width / 2, height / 2, 0, 0, 100, 100);

			activeSetRef.current = targetSet;
			setActiveSet(targetSet);
			isFirstLoad.current = false;
		};
		image.src = props.url;

		if (feTurbulence.current) {
			feTurbulence.current.setAttribute('seed', parseInt(Math.random() * 1000));
		}

		if (staticFluidStyleRef.current) {
			staticFluidStyleRef.current.innerHTML = `
				body.static-fluid .rnp-background-fluid-rect {
					animation-play-state: paused !important;
					animation-delay: -${parseInt(Math.random() * 150)}s !important;
				}
				body.static-fluid .rnp-background-fluid-rect canvas {
					animation-play-state: paused !important;
					animation-delay: -${parseInt(Math.random() * 60)}s !important;
				}
			`;
		}
	}, [props.url]);

	const onResize = () => {
		const { width, height } = document.body.getBoundingClientRect();
		const viewSize = Math.max(width, height);
		const canvasSize = viewSize * 0.707;

		const canvasListA = [canvas1A, canvas2A, canvas3A, canvas4A];
		const canvasListB = [canvas1B, canvas2B, canvas3B, canvas4B];
		for (let x = 0; x <= 1; x++) {
			for (let y = 0; y <= 1; y++) {
				const signX = x === 0 ? -1 : 1, signY = y === 0 ? -1 : 1;
				const left = `${(width / 2 + signX * canvasSize * 0.35) - canvasSize / 2}px`;
				const top = `${(height / 2 + signY * canvasSize * 0.35) - canvasSize / 2}px`;

				const cA = canvasListA[y * 2 + x]?.current;
				if (cA) {
					cA.style.width = `${canvasSize}px`;
					cA.style.height = `${canvasSize}px`;
					cA.style.left = left;
					cA.style.top = top;
				}
				const cB = canvasListB[y * 2 + x]?.current;
				if (cB) {
					cB.style.width = `${canvasSize}px`;
					cB.style.height = `${canvasSize}px`;
					cB.style.left = left;
					cB.style.top = top;
				}
			}
		}
	};

	useEffect(() => {
		window.addEventListener('resize', onResize);
		onResize();
		return () => {
			window.removeEventListener('resize', onResize);
		};
	}, []);

	// Ultra-Smooth, Zero-Overhead Deep Sub-Bass Outward Expansion Loop
	useEffect(() => {
		let animId = 0;
		let rollingBassPeak = 0.45;
		let smoothedDeepBass = 0.0;
		let freqDataArray = null;
		let lastScaleStr = '';

		const onVisibilityOrFocus = () => {
			if (!document.hidden) {
				playState.current = isPlayerPlaying();
			}
		};
		document.addEventListener('visibilitychange', onVisibilityOrFocus);
		window.addEventListener('focus', onVisibilityOrFocus);

		const renderAudioReactiveFluid = () => {
			const isPageOpen = pageOpenRef.current;
			if (!isPageOpen) {
				animId = 0;
				return;
			}
			animId = requestAnimationFrame(renderAudioReactiveFluid);

			const isPlaying = playState.current || isPlayerPlaying();
			const isReactive = audioReactiveRef.current;

			let rawDeepBass = 0.0;
			let hasRealSound = false;

			if (isReactive) {
				const audioData = fetchNativeAudioData();
				const analyser = window.loadedPlugins?.LibFrontendPlay?.currentAudioAnalyser;

				if (analyser && isPlaying) {
					if (!freqDataArray || freqDataArray.length !== analyser.frequencyBinCount) {
						freqDataArray = new Uint8Array(analyser.frequencyBinCount || 512);
					}
					analyser.getByteFrequencyData(freqDataArray);
				}

				// Strictly isolate ultra-low sub-bass (< 65Hz)
				const bassInfo = extractDeepSubBassEnergy(audioData, analyser, freqDataArray);
				rawDeepBass = bassInfo.deepSubBass;
				hasRealSound = bassInfo.hasSignal || (isPlaying && rawDeepBass > 0.005);
			}

			// Dynamic AGC with enhanced low-frequency sensitivity
			if (hasRealSound && rawDeepBass > 0.005) {
				rollingBassPeak = rollingBassPeak * 0.996 + rawDeepBass * 0.004;
			}
			const normalizedPeak = Math.max(0.10, Math.min(1.0, rollingBassPeak));
			const autoGain = Math.max(0.85, Math.min(2.4, 0.58 / normalizedPeak));
			const sensitivity = Math.max(0.2, Math.min(3.5, sensitivityRef.current ?? 1.0));

			const scaledDeepBass = hasRealSound ? Math.min(2.5, rawDeepBass * autoGain * sensitivity) : 0.0;

			// Ultra-Smooth Physics with Slow Majestic Attack (0.055) & Float Decay (0.982)
			const attackFactor = 0.055;
			const decayFactor = 0.982;

			if (scaledDeepBass > smoothedDeepBass) {
				smoothedDeepBass = smoothedDeepBass * (1.0 - attackFactor) + scaledDeepBass * attackFactor;
			} else {
				smoothedDeepBass = smoothedDeepBass * decayFactor;
			}

			if (smoothedDeepBass < 0.0005) {
				smoothedDeepBass = 0.0;
			}

			// Enhanced Visual Tension & Pure Outward Expansion Zoom
			const expansionScale = (isReactive && smoothedDeepBass > 0.0005)
				? 1.0 + Math.pow(Math.min(smoothedDeepBass, 2.0), 1.05) * 0.16
				: 1.0;

			const nextScaleStr = expansionScale > 1.0001
				? `scale(${expansionScale.toFixed(4)})`
				: '';

			if (nextScaleStr !== lastScaleStr) {
				if (motionWrapper.current) {
					motionWrapper.current.style.transform = nextScaleStr;
				}
				lastScaleStr = nextScaleStr;
			}
		};

		if (pageOpen) {
			animId = requestAnimationFrame(renderAudioReactiveFluid);
		}
		return () => {
			document.removeEventListener('visibilitychange', onVisibilityOrFocus);
			window.removeEventListener('focus', onVisibilityOrFocus);
			if (animId) cancelAnimationFrame(animId);
		};
	}, [pageOpen]);

	return (
		<>
			<style ref={staticFluidStyleRef} type="text/css">
				{`
					body.static-fluid .rnp-background-fluid-rect {
						animation-play-state: paused !important;
						animation-delay: 0s !important;
					}
					body.static-fluid .rnp-background-fluid-rect canvas {
						animation-play-state: paused !important;
						animation-delay: 0s !important;
					}
				`}
			</style>
			<svg width="0" height="0" style={{ position: 'absolute' }}>
				<filter id="fluid-filter" x="-20%" y="-20%" width="140%" height="140%" filterUnits="objectBoundingBox" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
					<feTurbulence ref={feTurbulence} type="fractalNoise" baseFrequency="0.005" numOctaves="1" seed="0" />
					<feDisplacementMap ref={feDisplacementMap} in="SourceGraphic" scale="400" />
				</filter>
			</svg>
			<div className="rnp-background-fluid">
				<div className="rnp-background-fluid-motion-wrapper" ref={motionWrapper}>
					<div className="rnp-background-fluid-rect" ref={fluidContainer}>
						<div
							className="rnp-background-fluid-layer"
							style={{
								opacity: activeSet === 'A' ? 1 : 0,
								transition: 'opacity 1.2s ease',
								position: 'absolute',
								width: '100%',
								height: '100%',
								left: 0,
								top: 0,
							}}
						>
							<canvas ref={canvas1A} className="rnp-background-fluid-canvas" canvasID="1" width="100" height="100" />
							<canvas ref={canvas2A} className="rnp-background-fluid-canvas" canvasID="2" width="100" height="100" />
							<canvas ref={canvas3A} className="rnp-background-fluid-canvas" canvasID="3" width="100" height="100" />
							<canvas ref={canvas4A} className="rnp-background-fluid-canvas" canvasID="4" width="100" height="100" />
						</div>
						<div
							className="rnp-background-fluid-layer"
							style={{
								opacity: activeSet === 'B' ? 1 : 0,
								transition: 'opacity 1.2s ease',
								position: 'absolute',
								width: '100%',
								height: '100%',
								left: 0,
								top: 0,
							}}
						>
							<canvas ref={canvas1B} className="rnp-background-fluid-canvas" canvasID="1" width="100" height="100" />
							<canvas ref={canvas2B} className="rnp-background-fluid-canvas" canvasID="2" width="100" height="100" />
							<canvas ref={canvas3B} className="rnp-background-fluid-canvas" canvasID="3" width="100" height="100" />
							<canvas ref={canvas4B} className="rnp-background-fluid-canvas" canvasID="4" width="100" height="100" />
						</div>
					</div>
				</div>
			</div>
		</>
	);
}

function SolidBackground() {
	return (
		<div className="rnp-background-solid"></div>
	);
}
