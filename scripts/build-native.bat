@echo off
setlocal

call "E:\Microsoft Visual Studio\18\Community\VC\Auxiliary\Build\vcvars64.bat"
if %errorlevel% neq 0 (
    echo [Error] Failed to initialize MSVC x64 environment.
    exit /b 1
)

cd /d "%~dp0\.."

echo [Compiling] native\wasapi_visualizer.cpp -> native\wasapi_visualizer.dll (x64)
cl /nologo /std:c++17 /O2 /LD /EHsc /MD native\wasapi_visualizer.cpp /Fe:native\wasapi_visualizer.dll /Fo:native\wasapi_visualizer.obj ole32.lib avrt.lib
if %errorlevel% neq 0 (
    echo [Error] Compilation failed.
    exit /b 1
)

if exist native\wasapi_visualizer.obj del native\wasapi_visualizer.obj
if exist native\wasapi_visualizer.exp del native\wasapi_visualizer.exp
if exist native\wasapi_visualizer.lib del native\wasapi_visualizer.lib

echo [Success] wasapi_visualizer.dll compiled successfully!
