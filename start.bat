@echo off
title Shahzaib Video Downloader
cd /d "%~dp0"

where python >nul 2>nul
if errorlevel 1 (
  echo Python is not installed. Install it from https://www.python.org/downloads/ ^(tick "Add to PATH"^) and run this again.
  pause
  exit /b 1
)

where ffmpeg >nul 2>nul
if errorlevel 1 (
  echo ffmpeg not found - HD video and MP3 need it. Installing with winget...
  winget install -e --id Gyan.FFmpeg --accept-source-agreements --accept-package-agreements
  echo If ffmpeg was just installed, close this window and run start.bat again.
)

where deno >nul 2>nul
if errorlevel 1 (
  where node >nul 2>nul
  if errorlevel 1 (
    echo YouTube works best with Deno. Installing with winget...
    winget install -e --id DenoLand.Deno --accept-source-agreements --accept-package-agreements
  )
)

if not exist ".venv\Scripts\python.exe" (
  echo First run: setting up, please wait...
  python -m venv .venv
)
".venv\Scripts\python.exe" -m pip install -q --upgrade pip
".venv\Scripts\python.exe" -m pip install -q --upgrade -r server\requirements.txt

if "%PORT%"=="" set PORT=8000
if "%HOST%"=="" set HOST=0.0.0.0

echo.
echo  Video Downloader is running:  http://localhost:%PORT%
echo  Keep this window open. Press Ctrl+C to stop.
echo  (If Windows asks about the firewall, allow it so phones on your Wi-Fi can use it too.)
echo.
if not "%NO_BROWSER%"=="1" start "" http://localhost:%PORT%
".venv\Scripts\python.exe" -m uvicorn server.app:app --host %HOST% --port %PORT%
if not "%NO_BROWSER%"=="1" pause
