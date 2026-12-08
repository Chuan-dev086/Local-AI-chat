@echo off
setlocal EnableDelayedExpansion

:: 1. Check if Docker daemon is already running
docker info >nul 2>&1
if %errorlevel% equ 0 (
    echo [OK] Docker is already running.
    goto :start_services
)

:: 2. Launch Docker Desktop minimized in background
echo [INFO] Starting Docker Desktop minimized in background...
set "DOCKER_EXE=%LocalAppData%\Programs\DockerDesktop\Docker Desktop.exe"

if not exist "%DOCKER_EXE%" (
    set "DOCKER_EXE=C:\Users\User\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe"
)

if exist "%DOCKER_EXE%" (
    start "" /min "%DOCKER_EXE%"
) else (
    echo [WARN] Docker Desktop not found at custom path, letting PowerShell check default paths...
)

:: 3. Hand off immediately to PowerShell to start everything in parallel
:start_services
echo [INFO] Launching all services in parallel...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-all.ps1"
if errorlevel 1 (
    echo [ERROR] Startup script failed.
    pause
    exit /b 1
)

endlocal
