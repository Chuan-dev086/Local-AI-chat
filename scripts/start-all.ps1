$ErrorActionPreference = "Stop"
Write-Host "Running fast parallel startup script..." -ForegroundColor Cyan

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$BackendPort = 5000
$BackendHost = "127.0.0.1"
$BackendEnv = Join-Path $BackendDir ".env"

if (Test-Path $BackendEnv) {
  foreach ($line in Get-Content $BackendEnv) {
    if ($line -match '^\s*PORT\s*=\s*(\d+)\s*$') { $BackendPort = [int]$Matches[1] }
    if ($line -match '^\s*HOST\s*=\s*([^\s#]+)') { $BackendHost = $Matches[1].Trim('"', "'") }
  }
}
if ($BackendHost -in @("0.0.0.0", "::", "[::]")) { $BackendHost = "127.0.0.1" }

$BackendHealthUrl = "http://" + $BackendHost + ":" + $BackendPort + "/api/health"
$OllamaTagsUrl    = "http://127.0.0.1" + ":11434/api/tags"
$QdrantUrl        = "http://127.0.0.1" + ":6333/collections"
$FrontendUrl      = "http://127.0.0.1" + ":5173/"

# Import Windows API to minimize Docker Desktop and maximize the browser window
Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WinApi {
  [DllImport("user32.dll")]
  public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
}
"@

function Hide-DockerWindow {
  $dockerUi = Get-Process -Name "Docker Desktop" -ErrorAction SilentlyContinue
  foreach ($p in $dockerUi) {
    if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
      # 6 = Minimize to taskbar
      [WinApi]::ShowWindow($p.MainWindowHandle, 6) | Out-Null
    }
  }
}

function Test-DockerReady {
  try {
    $pipeExists = [System.IO.Directory]::GetFiles("\\.\pipe\") -contains "\\.\pipe\dockerDesktopLinuxEngine"
    if (-not $pipeExists) { return $false }
  } catch {
    return $false
  }

  $prevPref = $ErrorActionPreference
  $ErrorActionPreference = "Continue"
  try {
    cmd /c "docker ps >nul 2>&1"
    return ($LASTEXITCODE -eq 0)
  } finally {
    $ErrorActionPreference = $prevPref
  }
}

function Test-HttpReady([string]$Uri) {
  try { return [bool](Invoke-WebRequest -Uri $Uri -UseBasicParsing -TimeoutSec 1) }
  catch { return $false }
}

function Test-LocalPort([int]$Port) {
  return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1)
}

function Wait-HttpReady([string]$Name, [string]$Uri, [int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-HttpReady $Uri) { Write-Host "[OK] $Name is ready." -ForegroundColor Green; return }
    Start-Sleep -Milliseconds 500
  }
  throw "$Name did not become ready within $TimeoutSeconds seconds: $Uri"
}

function Start-ProjectTerminal([string]$WorkingDirectory, [string]$Command) {
  $quotedDirectory = $WorkingDirectory.Replace("'", "''")
  $scriptText = "Set-Location -LiteralPath '$quotedDirectory'; $Command"
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($scriptText))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $encoded) -WindowStyle Minimized | Out-Null
}

try {
  # 1. Start Ollama, MongoDB, Frontend, and Backend in parallel
  if (-not (Test-HttpReady $OllamaTagsUrl)) {
    $ollama = Get-Command ollama -ErrorAction SilentlyContinue
    if (-not $ollama) { throw "Ollama is not running and 'ollama' was not found on PATH." }
    Write-Host "Starting Ollama..." -ForegroundColor Yellow
    Start-Process -FilePath $ollama.Source -ArgumentList "serve" -WindowStyle Hidden | Out-Null
  }

  if (-not (Test-LocalPort 27017)) {
    $mongoService = Get-Service -Name "MongoDB" -ErrorAction SilentlyContinue
    if ($mongoService -and $mongoService.Status -ne "Running") {
      Write-Host "Starting MongoDB service..." -ForegroundColor Yellow
      try {
        Start-Service -Name "MongoDB"
      } catch {
        throw "Failed to start MongoDB service (try running start-ai-chat.bat as Administrator): $($_.Exception.Message)"
      }
    }
  }

  if (-not (Test-LocalPort 5173)) {
    Write-Host "Starting Frontend dev server..." -ForegroundColor Yellow
    Start-ProjectTerminal $FrontendDir "npm.cmd run dev -- --host 127.0.0.1"
  }

  if (-not (Test-LocalPort $BackendPort)) {
    Write-Host "Starting Backend dev server..." -ForegroundColor Yellow
    Start-ProjectTerminal $BackendDir "npm.cmd run dev"
  }

  # 2. Wait for Docker Desktop and start Qdrant (keep Docker window minimized)
  $ComposeFile = Join-Path $Root "docker-compose.yml"
  if (Test-Path $ComposeFile) {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
      throw "Docker CLI was not found. Install Docker Desktop and try again."
    }

    if (-not (Test-DockerReady)) {
      $dockerDesktop = @(
        "$env:LocalAppData\Programs\DockerDesktop\Docker Desktop.exe",
        "C:\Users\User\AppData\Local\Programs\DockerDesktop\Docker Desktop.exe",
        "C:\Program Files\Docker\Docker\Docker Desktop.exe",
        "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe"
      ) | Where-Object { Test-Path $_ } | Select-Object -First 1

      if ($dockerDesktop -and -not (Get-Process "Docker Desktop" -ErrorAction SilentlyContinue)) {
        Write-Host "Launching Docker Desktop in background..." -ForegroundColor Yellow
        Start-Process -FilePath $dockerDesktop -WindowStyle Minimized | Out-Null
      }

      Write-Host "Waiting for Docker engine..." -ForegroundColor Yellow -NoNewline
      $deadline = (Get-Date).AddSeconds(120)
      while (-not (Test-DockerReady)) {
        if ((Get-Date) -ge $deadline) {
          throw "Docker engine did not become ready within 120 seconds."
        }
        Hide-DockerWindow
        Write-Host "." -NoNewline -ForegroundColor Yellow
        Start-Sleep -Seconds 1
      }
      Hide-DockerWindow
      Write-Host "`n[OK] Docker engine is ready!" -ForegroundColor Green
    } else {
      Hide-DockerWindow
      Write-Host "[OK] Docker engine is already running." -ForegroundColor Green
    }

    Push-Location $Root
    try {
      $prevPref = $ErrorActionPreference
      $ErrorActionPreference = "Continue"
      docker compose up -d
      $composeExit = $LASTEXITCODE
      $ErrorActionPreference = $prevPref
      if ($composeExit -ne 0) { throw "docker compose up -d failed with exit code $composeExit." }
    } finally {
      Pop-Location
    }
    Wait-HttpReady "Qdrant" $QdrantUrl 90
  }

  # 3. Verify all backend and infrastructure services are ready
  $deadline = (Get-Date).AddSeconds(45)
  while (-not (Test-LocalPort 27017) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  if (-not (Test-LocalPort 27017)) {
    throw "MongoDB is not listening on localhost:27017. Start MongoDB and retry."
  }
  Write-Host "[OK] MongoDB is ready." -ForegroundColor Green

  Wait-HttpReady "Ollama" $OllamaTagsUrl 120
  Wait-HttpReady "Backend" $BackendHealthUrl 90
  Wait-HttpReady "Frontend" $FrontendUrl 90

  # 4. Launch an isolated normal Brave window (with full address bar & tabs) and maximize it via Win32 API
  $AppProfileDir = Join-Path $env:TEMP "local-ai-chat-browser"
  $bravePath = "C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe"

  if (Test-Path -LiteralPath $bravePath) {
    Write-Host "Opening Local AI Chat in isolated Brave window..." -ForegroundColor Cyan
    Start-Process -FilePath $bravePath -ArgumentList @(
      "--new-window",
      "--user-data-dir=`"$AppProfileDir`"",
      "--no-first-run",
      "--no-default-browser-check",
      $FrontendUrl
    ) | Out-Null

    $deadline = (Get-Date).AddSeconds(8)
    while ((Get-Date) -lt $deadline) {
      $appCim = Get-CimInstance Win32_Process -Filter "Name = 'brave.exe' AND CommandLine LIKE '%local-ai-chat-browser%'" -ErrorAction SilentlyContinue
      $maximized = $false
      foreach ($c in $appCim) {
        $p = Get-Process -Id $c.ProcessId -ErrorAction SilentlyContinue
        if ($p -and $p.MainWindowHandle -ne [IntPtr]::Zero) {
          # 3 = SW_SHOWMAXIMIZED
          [WinApi]::ShowWindow($p.MainWindowHandle, 3) | Out-Null
          $maximized = $true
          break
        }
      }
      if ($maximized) { break }
      Start-Sleep -Milliseconds 300
    }
  } else {
    Write-Host "[WARN] Brave not found at $bravePath, falling back to default browser." -ForegroundColor Yellow
    Start-Process $FrontendUrl
  }

  Write-Host "`nAll services ready! Local AI Chat is open in full screen." -ForegroundColor Green
} catch {
  Write-Host "`nStartup failed: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}