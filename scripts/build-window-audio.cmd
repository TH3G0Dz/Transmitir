@echo off
setlocal
cd /d "%~dp0.."
for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "vsInstall=%%i"
if not defined vsInstall (
  echo Instale o Visual Studio Build Tools com C++ e o Windows SDK. 1>&2
  exit /b 1
)
call "%vsInstall%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
if not exist vendor mkdir vendor
cl /nologo /O2 /MT /EHsc /std:c++17 /DNTDDI_VERSION=0x0A00000B desktop\native\window-audio.cpp /Fovendor\window-audio.obj /Fevendor\window-audio.exe /link mmdevapi.lib ole32.lib user32.lib
