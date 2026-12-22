param(
  [ValidateSet("mock", "live")] [string]$Mode = "mock",
  [string]$DatabaseUrl = $env:TRAINING_DATABASE_URL,
  [string]$DatabaseName = $env:TRAINING_DB_NAME,
  [string]$StorageDir = "",
  [int]$Port = 3110,
  [switch]$LiveApproved,
  [switch]$DiagnosticBudget,
  [switch]$Build
)
$ErrorActionPreference = "Stop"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
Set-Location $root
if (-not $DatabaseUrl -or -not $DatabaseName) {
  throw "Provide -DatabaseUrl and -DatabaseName for a separate local *_test database on port 5434."
}
if ($Mode -eq "live" -and -not $LiveApproved) {
  throw "Live mode requires -LiveApproved. Use -Mode mock for automated tests or an explicitly marked demonstration."
}
if (-not $DatabaseName.EndsWith("_test") -or $DatabaseName -in @("nop_trainer", "nop_trainer_test")) {
  throw "Training cannot use the production or saved database."
}
if (-not $StorageDir) { $StorageDir = Join-Path $root "reports\phase-4.6\training-demo-storage" }
New-Item -ItemType Directory -Force -Path $StorageDir | Out-Null
$runDir = Join-Path $root ".training-run"
New-Item -ItemType Directory -Force -Path $runDir | Out-Null
$pidFile = Join-Path $runDir "pids.json"
if (Test-Path $pidFile) {
  $old = Get-Content $pidFile -Raw | ConvertFrom-Json
  if ((Get-Process -Id $old.serverPid -ErrorAction SilentlyContinue)) {
    throw "Training server is already running (PID $($old.serverPid)). Run phase46-training-stop.ps1 first."
  }
}

if ($Build -or -not (Test-Path (Join-Path $root ".next\BUILD_ID"))) {
  npm run build:local
  if ($LASTEXITCODE -ne 0) { throw "Training build failed." }
}

$env:TRAINING_MODE = "1"
$env:TRAINING_DB_NAME = $DatabaseName
$env:DATABASE_URL = $DatabaseUrl
$env:DIRECT_URL = $DatabaseUrl
$env:TRAINING_STORAGE_DIR = $StorageDir
$env:TRAINING_COOKIE_NAME = "nop_training_session"
$env:TRAINING_LLM_MODE = $Mode
$env:COURSE_ACCESS_CODES = "pilot:train"
$env:STUDENT_IDENTITY = "nickname"
$env:LLM_PROVIDER = "chat"
$env:LLM_MAX_RETRIES = "0"
$env:CHAT_JSON_MODE = "json_object"
$env:CHAT_STREAM_USAGE = "true"
$env:MODEL_PRICES_JSON = '{"openai/gpt-4.1":{"inputPer1M":216.95908,"outputPer1M":867.83632,"currency":"RUB"},"openai/gpt-4o-mini":{"inputPer1M":16.271931,"outputPer1M":65.087724,"currency":"RUB"}}'
$env:ROLE_MODEL = "openai/gpt-4o-mini"
$env:GRADER_MODEL = "openai/gpt-4.1"
$env:TRAINING_LEDGER_PATH = Join-Path $root "reports\phase-4.5\ledger.json"
Remove-Item Env:TRAINING_DIAGNOSTIC_PACKAGE_MAX_CALLS -ErrorAction SilentlyContinue
Remove-Item Env:TRAINING_DIAGNOSTIC_PACKAGE_MAX_MICRO_RUB -ErrorAction SilentlyContinue
if ($DiagnosticBudget) {
  $env:TRAINING_DIAGNOSTIC_PACKAGE_MAX_CALLS = "8"
  $env:TRAINING_DIAGNOSTIC_PACKAGE_MAX_MICRO_RUB = "50000000"
}
if ($Mode -eq "live") {
  $env:TRAINING_LIVE_APPROVED = "1"
  Remove-Item Env:CHAT_BASE_URL -ErrorAction SilentlyContinue
  Remove-Item Env:CHAT_API_KEY -ErrorAction SilentlyContinue
  Remove-Item Env:CHAT_DEFAULT_HEADERS_JSON -ErrorAction SilentlyContinue
}

$check = if ($Mode -eq "mock") { "node scripts/phase46-check-training-env.mjs" } else { "node scripts/phase46-check-training-env.mjs" }
Invoke-Expression $check
if ($LASTEXITCODE -ne 0) { throw "Training database check failed." }

$mockPid = $null
if ($Mode -eq "mock") {
  $mockPidFile = Join-Path $runDir "mock.pid"
  $mockRunning = $false
  if (Test-Path $mockPidFile) {
    $candidate = [int](Get-Content $mockPidFile -Raw).Trim()
    if (Get-Process -Id $candidate -ErrorAction SilentlyContinue) { $mockRunning = $true }
  }
  if (-not $mockRunning) {
    $node = (Get-Command node).Source
    $tsx = Join-Path $root "node_modules\tsx\dist\cli.mjs"
    $mockPid = (Start-Process -FilePath $node -ArgumentList @($tsx, "scripts\phase46-training-mock-llm.ts") -WorkingDirectory $root -WindowStyle Hidden -PassThru).Id
    Set-Content -Path $mockPidFile -Value $mockPid -Encoding ascii
    $env:MOCK_LLM_PORT = "4011"
  }
  $env:CHAT_BASE_URL = "http://127.0.0.1:4011/v1"
  $env:CHAT_API_KEY = "training-mock"
}
if ($Mode -eq "live") {
  npx tsx -C react-server scripts\phase46-live-preflight.ts
  if ($LASTEXITCODE -ne 0) { throw "Live budget preflight failed." }
}

$log = Join-Path $runDir "training-server.log"
$server = Start-Process -FilePath "npm.cmd" -ArgumentList @("run", "start", "--", "-H", "127.0.0.1", "-p", "$Port") -WorkingDirectory $root -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError (Join-Path $runDir "training-server.err.log") -PassThru
$pids = @{ serverPid = $server.Id; mockPid = $mockPid; mode = $Mode; port = $Port; database = $DatabaseName; storage = $StorageDir }
$pids | ConvertTo-Json | Set-Content -Path $pidFile -Encoding utf8
$url = "http://127.0.0.1:$Port/api/training/health"
$ok = $false
for ($i = 0; $i -lt 90; $i++) {
  Start-Sleep -Seconds 1
  if ($server.HasExited) { break }
  try {
    $health = Invoke-RestMethod -Uri $url -TimeoutSec 2
    if ($health.ok -eq $true) { $ok = $true; break }
  } catch { }
}
if (-not $ok) {
  & (Join-Path $PSScriptRoot "phase46-training-stop.ps1")
  throw "Training server did not pass health-check. See $log"
}
Write-Output "TRAINING_READY http://127.0.0.1:$Port/training"
Write-Output "MODE=$Mode"
Write-Output "DB=$DatabaseName"
Write-Output "SYNTHETIC_ACCESS=pilot:train"
