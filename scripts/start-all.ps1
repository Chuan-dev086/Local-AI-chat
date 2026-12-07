$ErrorActionPreference = "Stop"
Write-Host "Running script from: $PSCommandPath" -ForegroundColor DarkGray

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

$BackendHealthUrl = "http://$BackendHost`:$BackendPort/api/health"
$OllamaTagsUrl = "http://127.0.0.1:11434/api/tags"
$FrontendUrl = "http://localhost:5173/"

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
  try { return [bool](Invoke-WebRequest -Uri $Uri -UseBasicParsing -TimeoutSec 3) }
  catch { return $false }
}

function Test-LocalPort([int]$Port) {
  return [bool](Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue | Select-Object -First 1)
}

function Wait-HttpReady([string]$Name, [string]$Uri, [int]$TimeoutSeconds) {
  $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
  while ((Get-Date) -lt $deadline) {
    if (Test-HttpReady $Uri) { Write-Host "$Name is ready: $Uri" -ForegroundColor Green; return }
    Start-Sleep -Seconds 2
  }
  throw "$Name did not become ready within $TimeoutSeconds seconds: $Uri"
}

function Start-ProjectTerminal([string]$WorkingDirectory, [string]$Command) {
  $quotedDirectory = $WorkingDirectory.Replace("'", "''")
  $scriptText = "Set-Location -LiteralPath '$quotedDirectory'; $Command"
  $encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($scriptText))
  Start-Process -FilePath "powershell.exe" -ArgumentList @("-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", $encoded) -WindowStyle Normal | Out-Null
}

try {
  $ComposeFile = Join-Path $Root "docker-compose.yml"
  if (Test-Path $ComposeFile) {
    if (-not (Get-Command docker -ErrorAction SilentlyContinue)) {
      throw "Docker CLI was not found. Install Docker Desktop and try again."
    }

    if (-not (Test-DockerReady)) {
      $dockerDesktop = @(
        "C:\Program Files\Docker\Docker\Docker Desktop.exe",
        "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe",
        "$env:ProgramW6432\Docker\Docker\Docker Desktop.exe"
      ) | Where-Object { Test-Path $_ } | Select-Object -First 1

      if (-not $dockerDesktop) {
        throw "Docker Desktop is not running and its executable could not be found."
      }

      Write-Host "Starting Docker Desktop and waiting for engine..." -ForegroundColor Yellow
      Start-Process -FilePath $dockerDesktop | Out-Null

      $deadline = (Get-Date).AddSeconds(120)
      while (-not (Test-DockerReady)) {
        if ((Get-Date) -ge $deadline) {
          throw "Docker engine did not become ready within 120 seconds."
        }
        Write-Host "." -NoNewline -ForegroundColor Yellow
        Start-Sleep -Seconds 3
      }
      Write-Host "`nDocker engine is ready!" -ForegroundColor Green
    } else {
      Write-Host "Docker engine is already running." -ForegroundColor Green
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
    Write-Host "Docker Compose services are ready." -ForegroundColor Green
    Wait-HttpReady "Qdrant" "http://127.0.0.1:6333/collections" 90
  }

  if (-not (Test-HttpReady $OllamaTagsUrl)) {
    $ollama = Get-Command ollama -ErrorAction SilentlyContinue
    if (-not $ollama) { throw "Ollama is not running and 'ollama' was not found on PATH." }
    Write-Host "Starting Ollama in the background..."
    Start-Process -FilePath $ollama.Source -ArgumentList "serve" -WindowStyle Hidden | Out-Null
    Wait-HttpReady "Ollama" $OllamaTagsUrl 120
  } else {
    Write-Host "Ollama is already running." -ForegroundColor Green
  }

  if (-not (Test-LocalPort 27017)) {
    $mongoService = Get-Service -Name "MongoDB" -ErrorAction SilentlyContinue
    if ($mongoService -and $mongoService.Status -ne "Running") {
      Write-Host "Starting the MongoDB Windows service..."
      try {
        Start-Service -Name "MongoDB"
      } catch {
        throw "Failed to start MongoDB service (try running start-ai-chat.bat as Administrator): $($_.Exception.Message)"
      }
      $deadline = (Get-Date).AddSeconds(45)
      while (-not (Test-LocalPort 27017) -and (Get-Date) -lt $deadline) { Start-Sleep -Seconds 2 }
    }
  }
  if (-not (Test-LocalPort 27017)) {
    throw "MongoDB is not listening on localhost:27017. Start MongoDB and retry."
  }
  Write-Host "MongoDB is ready on port 27017." -ForegroundColor Green

  if (Test-LocalPort $BackendPort) {
    if (-not (Test-HttpReady $BackendHealthUrl)) {
      throw "Port $BackendPort is occupied, but the Local AI Chat health endpoint did not respond. No backend process was started."
    }
    Write-Host "Backend is already running." -ForegroundColor Green
  } else {
    Start-ProjectTerminal $BackendDir "npm.cmd run dev"
    Wait-HttpReady "Backend" $BackendHealthUrl 90
  }

  if (Test-LocalPort 5173) {
    if (-not (Test-HttpReady $FrontendUrl)) {
      throw "Port 5173 is occupied, but the frontend did not respond. No frontend process was started."
    }
    Write-Host "Frontend is already running." -ForegroundColor Green
  } else {
    Start-ProjectTerminal $FrontendDir "npm.cmd run dev -- --host 127.0.0.1"
    Wait-HttpReady "Frontend" $FrontendUrl 90
  }

  Start-Process $FrontendUrl
  Write-Host "Local AI Chat is open in your browser." -ForegroundColor Green
} catch {
  Write-Host "`nStartup failed: $($_.Exception.Message)" -ForegroundColor Red
  exit 1
}
