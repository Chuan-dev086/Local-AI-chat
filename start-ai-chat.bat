@echo off
setlocal EnableDelayedExpansion

:: 1. Check if Docker daemon is already running and responsive
docker info >nul 2>&1
if %errorlevel% equ 0 (
    echo [OK] Docker is already running. Skipping Docker startup...
    goto :start_services
)

:: 2. Docker is not running -> launch from your exact Docker Desktop path
echo [INFO] Docker is not running. Starting Docker Desktop...
set "DOCKER_EXE=%LocalAppData%\Programs\DockerDesktop\Docker Desktop.exe"

if not exist "%DOCKER_EXE%" (
    set "DOCKER_EXE=C:\Users\User\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe"
)

if not exist "%DOCKER_EXE%" (
    echo [ERROR] Could not find Docker Desktop at "%DOCKER_EXE%".
    pause
    exit /b 1
)

start "" "%DOCKER_EXE%"

:: 3. Poll every 3 seconds until Docker engine is actually ready (max 120s)
set /a COUNT=0
:wait_docker
timeout /t 3 /nobreak >nul
set /a COUNT+=3
docker info >nul 2>&1
if %errorlevel% equ 0 (
    echo.
    echo [OK] Docker engine is ready!
    goto :start_services
)

if %COUNT% geq 120 (
    echo.
    echo [ERROR] Timed out waiting for Docker engine after 120 seconds.
    pause
    exit /b 1
)

<nul set /p=.
goto :wait_docker

:: 4. Hand off to PowerShell script to start Qdrant, Ollama, MongoDB, Backend & Frontend
:start_services
echo [INFO] Launching project services...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-all.ps1"
if errorlevel 1 (
    echo [ERROR] Startup script failed.
    pause
    exit /b 1
)

endlocal