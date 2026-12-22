$ErrorActionPreference = "SilentlyContinue"
$root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$runDir = Join-Path $root ".training-run"
$pidFile = Join-Path $runDir "pids.json"
if (Test-Path $pidFile) {
  $pids = Get-Content $pidFile -Raw | ConvertFrom-Json
  foreach ($pidValue in @($pids.serverPid, $pids.mockPid)) {
    if ($pidValue) { & taskkill /PID ([int]$pidValue) /T /F | Out-Null }
  }
  Remove-Item $pidFile -Force
}
$mockPidFile = Join-Path $runDir "mock.pid"
if (Test-Path $mockPidFile) {
  $mockPid = [int](Get-Content $mockPidFile -Raw).Trim()
  & taskkill /PID $mockPid /T /F | Out-Null
  Remove-Item $mockPidFile -Force
}
Write-Output "TRAINING_STOPPED"
