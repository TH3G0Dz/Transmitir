@echo off
setlocal
cd /d "%~dp0.."
if exist ".runtime\zig-x86_64-windows-0.14.1\zig.exe" (
  set "ZIG_GLOBAL_CACHE_DIR=%CD%\.runtime\zig-cache"
  .runtime\zig-x86_64-windows-0.14.1\zig.exe cc -std=c++17 -fno-exceptions -fno-rtti -O2 -Ivendor/nvcodec desktop/native/dxgi-nvenc.cpp -o vendor/dxgi-nvenc.exe -ld3d11 -ldxgi -luser32 || exit /b 1
  exit /b 0
)
for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "vsInstall=%%i"
call "%vsInstall%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cl /nologo /O2 /MT /std:c++17 /Ivendor\nvcodec desktop\native\dxgi-nvenc.cpp /Fovendor\dxgi-nvenc.obj /Fevendor\dxgi-nvenc.exe /link dxgi.lib d3d11.lib user32.lib
