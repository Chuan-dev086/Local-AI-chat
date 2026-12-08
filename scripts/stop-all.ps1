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

    # 向上追溯最多 6 层父进程，收集整条调用链的命令行，并找到最顶层的项目终端窗口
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
      # 顺便查找该终端树下的 OpenConsole.exe（Windows Terminal 标签页宿主进程）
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

# 1. 限定只在主流浏览器中匹配标题为 frontend / AI Chat / 5173 的标签页并发送 Ctrl+W
Add-Type -AssemblyName Microsoft.VisualBasic
Add-Type -AssemblyName System.Windows.Forms
$browsers = @("brave", "chrome", "msedge", "firefox", "opera", "vivaldi")
$browserProcs = Get-Process | Where-Object {
  ($browsers -contains $_.ProcessName.ToLower()) -and
  ($_.MainWindowTitle -match '(?i)^(frontend|AI Chat|Local AI Chat|.*5173)')
}
foreach ($proc in $browserProcs) {
  try {
    [Microsoft.VisualBasic.Interaction]::AppActivate($proc.Id) | Out-Null
    Start-Sleep -Milliseconds 150
    [System.Windows.Forms.SendKeys]::SendWait("^w")
    Write-Host "Closed browser tab in $($proc.ProcessName) ($($proc.MainWindowTitle))." -ForegroundColor Green
  } catch { }
}

# 2. 关闭前端 (5173) 和后端 (5000) 及其终端窗口
Stop-ProjectListener 5173 "Frontend"
Stop-ProjectListener $BackendPort "Backend"

# 3. 安全停止容器并彻底关闭 Docker Desktop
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
