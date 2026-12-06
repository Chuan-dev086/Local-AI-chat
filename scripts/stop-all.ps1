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
    $commandLine = [string]$process.CommandLine
    $isProjectProcess = $commandLine.IndexOf($Root, [StringComparison]::OrdinalIgnoreCase) -ge 0
    $isExpectedCommand = if ($Service -eq "Backend") { $commandLine -match '(?i)(backend[\\/](server\.js|node_modules[\\/]\.bin[\\/]nodemon)|nodemon.*server\.js)' } else { $commandLine -match '(?i)(frontend[\\/].*(vite|node_modules)|vite\.js)' }
    if ($isProjectProcess -and $isExpectedCommand) {
      Stop-Process -Id $processId -Force
      Write-Host "Stopped this project's $Service listener (PID $processId) on port $Port." -ForegroundColor Green
    } else {
      Write-Host "Left port $Port untouched: its listener is not identifiable as this project's $Service process (PID $processId)." -ForegroundColor Yellow
    }
  }
}

Stop-ProjectListener 5173 "Frontend"
Stop-ProjectListener $BackendPort "Backend"

$ComposeFile = Join-Path $Root "docker-compose.yml"
if (Test-Path $ComposeFile) {
  if (Get-Command docker -ErrorAction SilentlyContinue) {
    docker info --format "{{.ServerVersion}}" 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) {
      Push-Location $Root
      try { docker compose stop; if ($LASTEXITCODE -ne 0) { throw "docker compose stop failed." } }
      finally { Pop-Location }
      Write-Host "Docker Compose services stopped; persisted data was preserved." -ForegroundColor Green
    } else { Write-Host "Docker is not running; skipped docker compose stop." }
  } else { Write-Host "Docker CLI was not found; skipped docker compose stop." }
}

Write-Host "Ollama and MongoDB were left running so other local apps can keep using them."
