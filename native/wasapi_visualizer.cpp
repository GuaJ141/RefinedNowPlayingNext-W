#include "betterncm_plugin.h"
#include <windows.h>
#include <mmdeviceapi.h>
#include <audioclient.h>
#include <vector>
#include <string>
#include <mutex>
#include <thread>
#include <atomic>
#include <cmath>
#include <sstream>
#include <complex>
#include <algorithm>
#include <cstdint>

static std::atomic<bool> g_running(false);
static std::atomic<bool> g_deviceChanged(false);
static std::thread g_captureThread;
static std::mutex g_dataMutex;

constexpr int WAVEFORM_POINTS = 128;
constexpr int FFT_SIZE = 1024;
constexpr int SPECTRUM_BARS = 96;
constexpr float PI_F = 3.14159265358979323846f;

static float g_waveformBuffer[WAVEFORM_POINTS] = {0.0f};
static float g_spectrumBuffer[SPECTRUM_BARS] = {0.0f};
static float g_rawPcmBuffer[FFT_SIZE] = {0.0f};

// CAVA & Foobar inspired Continuous Mel FilterBank & Spatial Smoothing DSP Pipeline
struct FilterBankBin {
	float kStart;
	float kCenter;
	float kEnd;
};

static FilterBankBin g_filterBank[SPECTRUM_BARS];
static bool g_filterBankInitialized = false;
static int g_currentSampleRate = 0;

static inline float MelToFreq(float mel) {
	return 700.0f * (powf(10.0f, mel / 2595.0f) - 1.0f);
}

static inline float FreqToMel(float freq) {
	return 2595.0f * log10f(1.0f + freq / 700.0f);
}

static void InitFilterBank(int sampleRate) {
	if (sampleRate <= 0) sampleRate = 48000;
	if (g_filterBankInitialized && g_currentSampleRate == sampleRate) return;

	g_currentSampleRate = sampleRate;
	const float minFreq = 30.0f;
	const float maxFreq = 16000.0f;
	const float binHz = (float)sampleRate / (float)FFT_SIZE;

	const float minMel = FreqToMel(minFreq);
	const float maxMel = FreqToMel(maxFreq);

	float corners[SPECTRUM_BARS + 2];
	for (int i = 0; i < SPECTRUM_BARS + 2; i++) {
		float frac = (float)i / (float)(SPECTRUM_BARS + 1);
		float mel = minMel + frac * (maxMel - minMel);
		corners[i] = MelToFreq(mel);
	}

	for (int i = 0; i < SPECTRUM_BARS; i++) {
		float kStart = corners[i] / binHz;
		float kCenter = corners[i + 1] / binHz;
		float kEnd = corners[i + 2] / binHz;

		kStart = (std::max)(1.0f, (std::min)((float)(FFT_SIZE / 2 - 1), kStart));
		kCenter = (std::max)(kStart, (std::min)((float)(FFT_SIZE / 2 - 1), kCenter));
		kEnd = (std::max)(kCenter + 0.05f, (std::min)((float)(FFT_SIZE / 2 - 1), kEnd));

		g_filterBank[i].kStart = kStart;
		g_filterBank[i].kCenter = kCenter;
		g_filterBank[i].kEnd = kEnd;
	}
	g_filterBankInitialized = true;
}

// Radix-2 Cooley-Tukey FFT with Continuous Mel FilterBank & Spatial Smoothing
static void ComputeFFT(const float* timeData, float* spectrumOut, int sampleRate) {
	InitFilterBank(sampleRate);

	std::complex<float> x[FFT_SIZE];
	for (int i = 0; i < FFT_SIZE; i++) {
		// Hann windowing to eliminate spectral leakage
		float window = 0.5f * (1.0f - cosf(2.0f * PI_F * (float)i / (FFT_SIZE - 1)));
		x[i] = std::complex<float>(timeData[i] * window, 0.0f);
	}

	// Bit-reversal permutation
	for (int i = 1, j = 0; i < FFT_SIZE; i++) {
		int bit = FFT_SIZE >> 1;
		for (; j & bit; bit >>= 1) j ^= bit;
		j ^= bit;
		if (i < j) std::swap(x[i], x[j]);
	}

	// Cooley-Tukey FFT
	for (int len = 2; len <= FFT_SIZE; len <<= 1) {
		float ang = -2.0f * PI_F / (float)len;
		std::complex<float> wlen(cosf(ang), sinf(ang));
		for (int i = 0; i < FFT_SIZE; i += len) {
			std::complex<float> w(1.0f, 0.0f);
			for (int j = 0; j < len / 2; j++) {
				std::complex<float> u = x[i + j];
				std::complex<float> v = x[i + j + len / 2] * w;
				x[i + j] = u + v;
				x[i + j + len / 2] = u - v;
				w *= wlen;
			}
		}
	}

	// Real magnitude spectrum (normalized to 2/N)
	float magnitudes[FFT_SIZE / 2];
	for (int i = 0; i < FFT_SIZE / 2; i++) {
		magnitudes[i] = (std::abs(x[i]) * 2.0f) / (float)FFT_SIZE;
	}

	// 1. Continuous CAVA-style Band Energy Integration
	float rawBands[SPECTRUM_BARS];
	for (int bar = 0; bar < SPECTRUM_BARS; bar++) {
		const auto& fb = g_filterBank[bar];
		float bandEnergy = 0.0f;

		int iStart = (int)floorf(fb.kStart);
		int iEnd = (int)ceilf(fb.kEnd);
		iStart = (std::max)(1, (std::min)(FFT_SIZE / 2 - 1, iStart));
		iEnd = (std::max)(iStart, (std::min)(FFT_SIZE / 2 - 1, iEnd));

		if (iStart == iEnd || (fb.kEnd - fb.kStart) <= 1.0f) {
			// Continuous linear interpolation for narrow low-frequency bins (prevents zero-weight dead bars)
			float k = fb.kCenter;
			int k0 = (std::max)(1, (std::min)(FFT_SIZE / 2 - 2, (int)floorf(k)));
			int k1 = k0 + 1;
			float t = k - (float)k0;
			t = (std::max)(0.0f, (std::min)(1.0f, t));
			bandEnergy = (1.0f - t) * magnitudes[k0] + t * magnitudes[k1];
		} else {
			// Continuous trapezoidal integration for wider mid-high frequency bins
			float totalWeight = 0.0f;
			for (int b = iStart; b <= iEnd; b++) {
				float bMin = (std::max)(fb.kStart, (float)b - 0.5f);
				float bMax = (std::min)(fb.kEnd, (float)b + 0.5f);
				float overlap = (std::max)(0.0f, bMax - bMin);

				float distToCenter = fabsf((float)b - fb.kCenter);
				float radius = (std::max)(0.5f, fabsf(fb.kEnd - fb.kStart) * 0.5f);
				float triWeight = (std::max)(0.15f, 1.0f - distToCenter / radius);

				float w = overlap * triWeight;
				bandEnergy += magnitudes[b] * w;
				totalWeight += w;
			}
			if (totalWeight > 0.0001f) {
				bandEnergy /= totalWeight;
			} else {
				bandEnergy = magnitudes[iStart];
			}
		}

		rawBands[bar] = bandEnergy;
	}

	// 2. CAVA-style spatial neighbor smoothing (prevents isolated/dead spikes)
	float smoothBands[SPECTRUM_BARS];
	for (int bar = 0; bar < SPECTRUM_BARS; bar++) {
		float prev = rawBands[(std::max)(0, bar - 1)];
		float curr = rawBands[bar];
		float next = rawBands[(std::min)(SPECTRUM_BARS - 1, bar + 1)];
		smoothBands[bar] = prev * 0.18f + curr * 0.64f + next * 0.18f;
	}

	// 3. Psychoacoustic Equal-Loudness Tilt + Decibel Power Compression + Asymmetric ExpSmoother
	for (int bar = 0; bar < SPECTRUM_BARS; bar++) {
		float energy = smoothBands[bar];

		// Equal-Loudness psychoacoustic frequency compensation curve (ISO 226)
		float tilt = 1.0f + 2.4f * powf((float)bar / (float)SPECTRUM_BARS, 1.15f);

		// Decibel Power Compression (Linear dB mapped cleanly into [0.0, 1.0])
		float db = 20.0f * log10f(energy * tilt * 2.2f + 1e-4f);
		// Map [-48dB, 0dB] to [0.0, 1.0]
		float val = (db + 48.0f) / 48.0f;
		val = (std::max)(0.0f, (std::min)(1.0f, val));
		val = powf(val, 1.45f); // Natural dynamic contrast

		// Asymmetric ExpSmoother: Fast attack (0.75), Smooth decay (0.16)
		if (val > spectrumOut[bar]) {
			spectrumOut[bar] = spectrumOut[bar] * 0.25f + val * 0.75f;
		} else {
			spectrumOut[bar] = spectrumOut[bar] * 0.84f;
		}
	}
}

// Notification client for Windows audio endpoint changes
class AudioEndpointNotificationClient : public IMMNotificationClient {
private:
	LONG m_cRef;
	std::atomic<bool>& m_deviceChanged;

public:
	AudioEndpointNotificationClient(std::atomic<bool>& flag) : m_cRef(1), m_deviceChanged(flag) {}
	virtual ~AudioEndpointNotificationClient() {}

	ULONG STDMETHODCALLTYPE AddRef() override {
		return InterlockedIncrement(&m_cRef);
	}
	ULONG STDMETHODCALLTYPE Release() override {
		ULONG ulRef = InterlockedDecrement(&m_cRef);
		if (0 == ulRef) {
			delete this;
		}
		return ulRef;
	}
	HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, VOID** ppvInterface) override {
		if (riid == IID_IUnknown) {
			AddRef();
			*ppvInterface = static_cast<IUnknown*>(this);
		} else if (riid == __uuidof(IMMNotificationClient)) {
			AddRef();
			*ppvInterface = static_cast<IMMNotificationClient*>(this);
		} else {
			*ppvInterface = NULL;
			return E_NOINTERFACE;
		}
		return S_OK;
	}

	HRESULT STDMETHODCALLTYPE OnDefaultDeviceChanged(EDataFlow flow, ERole role, LPCWSTR pwstrDeviceId) override {
		if (flow == eRender && (role == eConsole || role == eMultimedia)) {
			m_deviceChanged.store(true, std::memory_order_release);
		}
		return S_OK;
	}
	HRESULT STDMETHODCALLTYPE OnDeviceAdded(LPCWSTR pwstrDeviceId) override {
		return S_OK;
	}
	HRESULT STDMETHODCALLTYPE OnDeviceRemoved(LPCWSTR pwstrDeviceId) override {
		m_deviceChanged.store(true, std::memory_order_release);
		return S_OK;
	}
	HRESULT STDMETHODCALLTYPE OnDeviceStateChanged(LPCWSTR pwstrDeviceId, DWORD dwNewState) override {
		m_deviceChanged.store(true, std::memory_order_release);
		return S_OK;
	}
	HRESULT STDMETHODCALLTYPE OnPropertyValueChanged(LPCWSTR pwstrDeviceId, const PROPERTYKEY key) override {
		return S_OK;
	}
};

template <typename T>
static void SafeRelease(T*& p) {
	if (p) {
		p->Release();
		p = nullptr;
	}
}

// WASAPI Loopback Audio Capture Worker with Automatic Reconnect & Invalidation Recovery
static void WasapiCaptureLoop() {
	HRESULT hr = CoInitializeEx(NULL, COINIT_MULTITHREADED);
	const bool coInitialized = SUCCEEDED(hr) || hr == RPC_E_CHANGED_MODE;

	IMMDeviceEnumerator* pEnumerator = nullptr;
	hr = CoCreateInstance(
		__uuidof(MMDeviceEnumerator),
		NULL,
		CLSCTX_ALL,
		__uuidof(IMMDeviceEnumerator),
		(void**)&pEnumerator
	);

	AudioEndpointNotificationClient* pNotificationClient = nullptr;
	if (SUCCEEDED(hr) && pEnumerator) {
		pNotificationClient = new AudioEndpointNotificationClient(g_deviceChanged);
		pEnumerator->RegisterEndpointNotificationCallback(pNotificationClient);
	}

	while (g_running.load(std::memory_order_relaxed)) {
		g_deviceChanged.store(false, std::memory_order_release);

		if (!pEnumerator) {
			hr = CoCreateInstance(
				__uuidof(MMDeviceEnumerator),
				NULL,
				CLSCTX_ALL,
				__uuidof(IMMDeviceEnumerator),
				(void**)&pEnumerator
			);
			if (SUCCEEDED(hr) && pEnumerator && !pNotificationClient) {
				pNotificationClient = new AudioEndpointNotificationClient(g_deviceChanged);
				pEnumerator->RegisterEndpointNotificationCallback(pNotificationClient);
			}
			if (FAILED(hr) || !pEnumerator) {
				Sleep(500);
				continue;
			}
		}

		IMMDevice* pDevice = nullptr;
		IAudioClient* pAudioClient = nullptr;
		IAudioCaptureClient* pCaptureClient = nullptr;
		WAVEFORMATEX* pwfx = nullptr;

		hr = pEnumerator->GetDefaultAudioEndpoint(eRender, eConsole, &pDevice);
		if (FAILED(hr) || !pDevice) {
			Sleep(500);
			continue;
		}

		hr = pDevice->Activate(__uuidof(IAudioClient), CLSCTX_ALL, NULL, (void**)&pAudioClient);
		if (FAILED(hr) || !pAudioClient) {
			SafeRelease(pDevice);
			Sleep(500);
			continue;
		}

		hr = pAudioClient->GetMixFormat(&pwfx);
		if (FAILED(hr) || !pwfx) {
			SafeRelease(pAudioClient);
			SafeRelease(pDevice);
			Sleep(500);
			continue;
		}

		// Requested buffer duration: 1 second (10,000,000 in 100ns units)
		REFERENCE_TIME hnsRequestedDuration = 10000000;
		hr = pAudioClient->Initialize(
			AUDCLNT_SHAREMODE_SHARED,
			AUDCLNT_STREAMFLAGS_LOOPBACK,
			hnsRequestedDuration,
			0,
			pwfx,
			NULL
		);

		if (FAILED(hr)) {
			CoTaskMemFree(pwfx);
			pwfx = nullptr;
			SafeRelease(pAudioClient);
			SafeRelease(pDevice);
			Sleep(500);
			continue;
		}

		hr = pAudioClient->GetService(__uuidof(IAudioCaptureClient), (void**)&pCaptureClient);
		if (FAILED(hr) || !pCaptureClient) {
			CoTaskMemFree(pwfx);
			pwfx = nullptr;
			SafeRelease(pAudioClient);
			SafeRelease(pDevice);
			Sleep(500);
			continue;
		}

		hr = pAudioClient->Start();
		if (FAILED(hr)) {
			SafeRelease(pCaptureClient);
			CoTaskMemFree(pwfx);
			pwfx = nullptr;
			SafeRelease(pAudioClient);
			SafeRelease(pDevice);
			Sleep(500);
			continue;
		}

		const bool isFloat = (pwfx->wFormatTag == WAVE_FORMAT_IEEE_FLOAT) ||
			(pwfx->wFormatTag == WAVE_FORMAT_EXTENSIBLE &&
			reinterpret_cast<WAVEFORMATEXTENSIBLE*>(pwfx)->SubFormat == KSDATAFORMAT_SUBTYPE_IEEE_FLOAT);

		const int channels = (std::max)(1, (int)pwfx->nChannels);
		const int bitsPerSample = pwfx->wBitsPerSample;
		const int sampleRate = (int)pwfx->nSamplesPerSec > 0 ? (int)pwfx->nSamplesPerSec : 48000;

		InitFilterBank(sampleRate);

		int consecutiveErrors = 0;

		while (g_running.load(std::memory_order_relaxed)) {
			if (g_deviceChanged.load(std::memory_order_acquire)) {
				break;
			}

			UINT32 packetLength = 0;
			hr = pCaptureClient->GetNextPacketSize(&packetLength);
			if (FAILED(hr)) {
				// Fatal WASAPI device errors require complete reinitialization
				if (hr == AUDCLNT_E_DEVICE_INVALIDATED ||
					hr == AUDCLNT_E_RESOURCES_INVALIDATED ||
					hr == AUDCLNT_E_SERVICE_NOT_RUNNING ||
					hr == AUDCLNT_E_NOT_INITIALIZED ||
					hr == E_HANDLE ||
					hr == E_INVALIDARG ||
					++consecutiveErrors > 25) {
					break;
				}
				Sleep(10);
				continue;
			}

			consecutiveErrors = 0;

			if (packetLength == 0) {
				{
					std::lock_guard<std::mutex> lock(g_dataMutex);
					for (int i = 0; i < WAVEFORM_POINTS; i++) {
						g_waveformBuffer[i] *= 0.7f;
					}
					for (int i = 0; i < SPECTRUM_BARS; i++) {
						g_spectrumBuffer[i] *= 0.7f;
					}
				}
				Sleep(8);
				continue;
			}

			BYTE* pData = nullptr;
			UINT32 numFramesRead = 0;
			DWORD flags = 0;

			hr = pCaptureClient->GetBuffer(&pData, &numFramesRead, &flags, NULL, NULL);
			if (FAILED(hr)) {
				if (hr == AUDCLNT_E_DEVICE_INVALIDATED ||
					hr == AUDCLNT_E_RESOURCES_INVALIDATED ||
					hr == AUDCLNT_E_SERVICE_NOT_RUNNING ||
					hr == AUDCLNT_E_BUFFER_ERROR ||
					++consecutiveErrors > 25) {
					break;
				}
				Sleep(8);
				continue;
			}

			if (SUCCEEDED(hr)) {
				if (!(flags & AUDCLNT_BUFFERFLAGS_SILENT) && pData && numFramesRead > 0) {
					std::lock_guard<std::mutex> lock(g_dataMutex);

					// 1. Time-Domain Sampling (Stereo averaged)
					int step = (std::max)(1, (int)numFramesRead / WAVEFORM_POINTS);
					for (int i = 0; i < WAVEFORM_POINTS; i++) {
						int frameIndex = (std::min)((int)numFramesRead - 1, i * step);
						float sample = 0.0f;

						if (isFloat) {
							float* floatData = reinterpret_cast<float*>(pData);
							if (channels >= 2) {
								sample = (floatData[frameIndex * channels] + floatData[frameIndex * channels + 1]) * 0.5f;
							} else {
								sample = floatData[frameIndex * channels];
							}
						} else if (bitsPerSample == 16) {
							short* shortData = reinterpret_cast<short*>(pData);
							if (channels >= 2) {
								sample = (static_cast<float>(shortData[frameIndex * channels]) + static_cast<float>(shortData[frameIndex * channels + 1])) / 65536.0f;
							} else {
								sample = static_cast<float>(shortData[frameIndex * channels]) / 32768.0f;
							}
						} else if (bitsPerSample == 32) {
							int* intData = reinterpret_cast<int*>(pData);
							if (channels >= 2) {
								sample = (static_cast<float>(intData[frameIndex * channels]) + static_cast<float>(intData[frameIndex * channels + 1])) / 4294967296.0f;
							} else {
								sample = static_cast<float>(intData[frameIndex * channels]) / 2147483648.0f;
							}
						} else if (bitsPerSample == 24) {
							int byteOffset = frameIndex * channels * 3;
							int32_t val1 = (static_cast<uint32_t>(pData[byteOffset]) << 8) |
							               (static_cast<uint32_t>(pData[byteOffset + 1]) << 16) |
							               (static_cast<uint32_t>(pData[byteOffset + 2]) << 24);
							if (channels >= 2) {
								int byteOffset2 = (frameIndex * channels + 1) * 3;
								int32_t val2 = (static_cast<uint32_t>(pData[byteOffset2]) << 8) |
								               (static_cast<uint32_t>(pData[byteOffset2 + 1]) << 16) |
								               (static_cast<uint32_t>(pData[byteOffset2 + 2]) << 24);
								sample = (static_cast<float>(val1) + static_cast<float>(val2)) / 4294967296.0f;
							} else {
								sample = static_cast<float>(val1) / 2147483648.0f;
							}
						}

						sample = (std::max)(-1.0f, (std::min)(1.0f, sample));
						g_waveformBuffer[i] = g_waveformBuffer[i] * 0.22f + sample * 0.78f;
					}

					// 2. Prepare FFT PCM Buffer (Stereo averaged)
					for (int i = 0; i < FFT_SIZE; i++) {
						int frameIndex = ((int)numFramesRead >= FFT_SIZE) ? ((int)numFramesRead - FFT_SIZE + i) : (i * (int)numFramesRead / FFT_SIZE);
						frameIndex = (std::max)(0, (std::min)((int)numFramesRead - 1, frameIndex));
						float sample = 0.0f;
						if (isFloat) {
							float* floatData = reinterpret_cast<float*>(pData);
							if (channels >= 2) {
								sample = (floatData[frameIndex * channels] + floatData[frameIndex * channels + 1]) * 0.5f;
							} else {
								sample = floatData[frameIndex * channels];
							}
						} else if (bitsPerSample == 16) {
							short* shortData = reinterpret_cast<short*>(pData);
							if (channels >= 2) {
								sample = (static_cast<float>(shortData[frameIndex * channels]) + static_cast<float>(shortData[frameIndex * channels + 1])) / 65536.0f;
							} else {
								sample = static_cast<float>(shortData[frameIndex * channels]) / 32768.0f;
							}
						} else if (bitsPerSample == 32) {
							int* intData = reinterpret_cast<int*>(pData);
							if (channels >= 2) {
								sample = (static_cast<float>(intData[frameIndex * channels]) + static_cast<float>(intData[frameIndex * channels + 1])) / 4294967296.0f;
							} else {
								sample = static_cast<float>(intData[frameIndex * channels]) / 2147483648.0f;
							}
						} else if (bitsPerSample == 24) {
							int byteOffset = frameIndex * channels * 3;
							int32_t val1 = (static_cast<uint32_t>(pData[byteOffset]) << 8) |
							               (static_cast<uint32_t>(pData[byteOffset + 1]) << 16) |
							               (static_cast<uint32_t>(pData[byteOffset + 2]) << 24);
							if (channels >= 2) {
								int byteOffset2 = (frameIndex * channels + 1) * 3;
								int32_t val2 = (static_cast<uint32_t>(pData[byteOffset2]) << 8) |
								               (static_cast<uint32_t>(pData[byteOffset2 + 1]) << 16) |
								               (static_cast<uint32_t>(pData[byteOffset2 + 2]) << 24);
								sample = (static_cast<float>(val1) + static_cast<float>(val2)) / 4294967296.0f;
							} else {
								sample = static_cast<float>(val1) / 2147483648.0f;
							}
						}
						g_rawPcmBuffer[i] = sample;
					}

					// 3. Compute Realtime FilterBank FFT
					ComputeFFT(g_rawPcmBuffer, g_spectrumBuffer, sampleRate);
				} else {
					std::lock_guard<std::mutex> lock(g_dataMutex);
					for (int i = 0; i < WAVEFORM_POINTS; i++) {
						g_waveformBuffer[i] *= 0.7f;
					}
					for (int i = 0; i < SPECTRUM_BARS; i++) {
						g_spectrumBuffer[i] *= 0.7f;
					}
				}

				pCaptureClient->ReleaseBuffer(numFramesRead);
			}

			Sleep(8); // ~120 Hz update
		}

		// Cleanup before reconnecting or exiting
		if (pAudioClient) pAudioClient->Stop();
		SafeRelease(pCaptureClient);
		if (pwfx) { CoTaskMemFree(pwfx); pwfx = nullptr; }
		SafeRelease(pAudioClient);
		SafeRelease(pDevice);

		{
			std::lock_guard<std::mutex> lock(g_dataMutex);
			for (int i = 0; i < WAVEFORM_POINTS; i++) g_waveformBuffer[i] = 0.0f;
			for (int i = 0; i < SPECTRUM_BARS; i++) g_spectrumBuffer[i] = 0.0f;
		}

		if (g_running.load(std::memory_order_relaxed)) {
			Sleep(400); // Backoff before reconnect
		}
	}

	if (pNotificationClient && pEnumerator) {
		pEnumerator->UnregisterEndpointNotificationCallback(pNotificationClient);
		SafeRelease(pNotificationClient);
	}
	SafeRelease(pEnumerator);

	if (coInitialized) {
		CoUninitialize();
	}
}

// Native API: returns JSON string with both waveform and spectrum data
static char* GetAudioData(void** args) {
	std::lock_guard<std::mutex> lock(g_dataMutex);
	std::ostringstream ss;
	ss << "{\"wave\":[";
	for (int i = 0; i < WAVEFORM_POINTS; i++) {
		ss << g_waveformBuffer[i];
		if (i < WAVEFORM_POINTS - 1) ss << ",";
	}
	ss << "],\"spectrum\":[";
	for (int i = 0; i < SPECTRUM_BARS; i++) {
		ss << g_spectrumBuffer[i];
		if (i < SPECTRUM_BARS - 1) ss << ",";
	}
	ss << "]}";

	std::string res = ss.str();
	char* resultStr = (char*)malloc(res.length() + 1);
	if (resultStr) {
		memcpy(resultStr, res.c_str(), res.length() + 1);
	}
	return resultStr;
}

// Legacy API backward-compatibility
static char* GetWaveformData(void** args) {
	std::lock_guard<std::mutex> lock(g_dataMutex);
	std::ostringstream ss;
	for (int i = 0; i < WAVEFORM_POINTS; i++) {
		ss << g_waveformBuffer[i];
		if (i < WAVEFORM_POINTS - 1) ss << ",";
	}
	std::string res = ss.str();
	char* resultStr = (char*)malloc(res.length() + 1);
	if (resultStr) {
		memcpy(resultStr, res.c_str(), res.length() + 1);
	}
	return resultStr;
}

extern "C" {
	BETTERNCM_EXPORT int BetterNCMPluginMain(PluginAPI* api) {
		if (!g_running.exchange(true)) {
			g_captureThread = std::thread(WasapiCaptureLoop);
			g_captureThread.detach();
		}

		if (api && api->addNativeAPI) {
			api->addNativeAPI(nullptr, 0, "rnp_get_audio_data", GetAudioData);
			api->addNativeAPI(nullptr, 0, "rnp_get_waveform_data", GetWaveformData);
		}
		return 0;
	}
}
