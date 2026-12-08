$ErrorActionPreference = "Stop"
$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$BackendPort = 5000
$BackendEnv = Join-Path $Root "backend\.env"
if (Test-Path $BackendEnv) {
  foreach ($line in Get-Content $BackendEnv) {
    if ($line -match '^\s*PORT\s*=\s*(\d+)\s*$') { $BackendPort = [int]$Matches[1] }
  }
}

function Stop-ProjectListener([int]$Port, [string]$Service) {
  $connections = @(Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue)
  if (-not $connections.Count) { Write-Host "$Service is not running on port $Port."; return }
  foreach ($processId in ($connections.OwningProcess | Sort-Object -Unique)) {
    $process = Get-CimInstance Win32_Process -Filter "ProcessId = $processId" -ErrorAction SilentlyContinue
    if (-not $process) { continue }
    $commandLine = [string]$process.CommandLine

    # Trace up to 6 parent processes to find the top-level project terminal window
    $chainCmds = @($commandLine)
    $targetPid = $processId
    $curr = $process
    for ($i = 0; $i -lt 6; $i++) {
      if (-not $curr -or -not $curr.ParentProcessId) { break }
      $parent = Get-CimInstance Win32_Process -Filter "ProcessId = $($curr.ParentProcessId)" -ErrorAction SilentlyContinue
      if (-not $parent) { break }
      $parentCmd = [string]$parent.CommandLine
      $chainCmds += $parentCmd
      if ($parentCmd.IndexOf($Root, [StringComparison]::OrdinalIgnoreCase) -ge 0 -or $parentCmd -match 'EncodedCommand') {
        $targetPid = $parent.ProcessId
        $curr = $parent
      } else {
        $curr = $parent
      }
    }

    $fullChain = $chainCmds -join " | "
    $isProjectProcess = $fullChain.IndexOf($Root, [StringComparison]::OrdinalIgnoreCase) -ge 0
    $isExpectedCommand = if ($Service -eq "Backend") {
      $fullChain -match '(?i)(server\.js|nodemon)'
    } else {
      $fullChain -match '(?i)(vite)'
    }

    if ($isProjectProcess -and $isExpectedCommand) {
      $consoleProcs = Get-CimInstance Win32_Process -Filter "ParentProcessId = $targetPid AND Name = 'OpenConsole.exe'" -ErrorAction SilentlyContinue

      taskkill /PID $targetPid /T /F 2>$null | Out-Null
      foreach ($cp in $consoleProcs) {
        Stop-Process -Id $cp.ProcessId -Force -ErrorAction SilentlyContinue
      }

      Write-Host "Stopped this project's $Service terminal and process tree (Root PID $targetPid) on port $Port." -ForegroundColor Green
    } else {
      Write-Host "Left port $Port untouched: its listener is not identifiable as this project's $Service process (PID $processId)." -ForegroundColor Yellow
    }
  }
}

# 1. Close the dedicated Local AI Chat browser instance by its isolated user-data-dir flag (works even when minimized or hidden)
$appBrowserProcs = Get-CimInstance Win32_Process -Filter "Name = 'brave.exe'" -ErrorAction SilentlyContinue |
  Where-Object { $_.CommandLine -like "*local-ai-chat-browser*" }

if ($appBrowserProcs) {
  foreach ($proc in $appBrowserProcs) {
    Stop-Process -Id $proc.ProcessId -Force -ErrorAction SilentlyContinue
  }
  Write-Host "Closed dedicated Local AI Chat browser window." -ForegroundColor Green
} else {
  Write-Host "Dedicated Local AI Chat browser window is not running."
}

# 2. Stop frontend (5173) and backend (5000) along with their terminal windows
Stop-ProjectListener 5173 "Frontend"
Stop-ProjectListener $BackendPort "Backend"

# 3. Stop Docker Compose services safely and close Docker Desktop
$ComposeFile = Join-Path $Root "docker-compose.yml"
if (Test-Path $ComposeFile) {
  if (Get-Command docker -ErrorAction SilentlyContinue) {
    $prevPref = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    cmd /c "docker info >nul 2>&1"
    $dockerRunning = ($LASTEXITCODE -eq 0)
    $ErrorActionPreference = $prevPref

    if ($dockerRunning) {
      Push-Location $Root
      try { docker compose stop; if ($LASTEXITCODE -ne 0) { throw "docker compose stop failed." } }
      finally { Pop-Location }
      Write-Host "Docker Compose services stopped; persisted data was preserved." -ForegroundColor Green
    } else {
      Write-Host "Docker is not running; skipped docker compose stop."
    }
  } else {
    Write-Host "Docker CLI was not found; skipped docker compose stop."
  }
}

$dockerProcs = Get-Process -Name "Docker Desktop", "com.docker.backend" -ErrorAction SilentlyContinue
if ($dockerProcs) {
  Write-Host "Closing Docker Desktop to free memory..." -ForegroundColor Yellow
  Stop-Process -Name "Docker Desktop", "com.docker.backend" -Force -ErrorAction SilentlyContinue
  Write-Host "Docker Desktop closed." -ForegroundColor Green
}

Write-Host "Ollama and MongoDB were left running so other local apps can keep using them."