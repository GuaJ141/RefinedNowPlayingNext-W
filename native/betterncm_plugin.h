#pragma once

#ifdef _WIN32
#define BETTERNCM_EXPORT __declspec(dllexport)
#else
#define BETTERNCM_EXPORT
#endif

enum NativeAPIType {
	NATIVE_API_STRING,
	NATIVE_API_INTEGER,
	NATIVE_API_FLOAT,
	NATIVE_API_BOOLEAN,
	NATIVE_API_POINTER
};

enum NCMProcessType {
	NCM_PROCESS_MAIN,
	NCM_PROCESS_RENDERER,
	NCM_PROCESS_OTHER
};

struct PluginAPI {
	int (*addNativeAPI)(NativeAPIType args[], int argsNum, const char* identifier, char* (*function)(void**));
	const char* betterncmVersion;
	NCMProcessType processType;
	const unsigned short(*ncmVersion)[3];
};

extern "C" {
	BETTERNCM_EXPORT int BetterNCMPluginMain(PluginAPI* api);
}
