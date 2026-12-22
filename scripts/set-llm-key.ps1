param(
  [string]$ApiKey,
  [switch]$RouterAI,
  [switch]$Check
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$envPath = Join-Path $root ".env"

if (-not (Test-Path $envPath)) {
  throw "Не найден .env: $envPath"
}

if ([string]::IsNullOrWhiteSpace($ApiKey)) {
  $secure = Read-Host "Вставьте API-ключ (ввод не отображается)"
  $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    $ApiKey = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
  }
}

$ApiKey = $ApiKey.Trim()
if ([string]::IsNullOrWhiteSpace($ApiKey)) {
  throw "Ключ пустой — изменения не внесены."
}

$updates = [ordered]@{
  "LLM_PROVIDER"    = "openai"
  "OPENAI_API_KEY"  = $ApiKey
  "OPENAI_BASE_URL" = ""
  "ROLE_MODEL"      = "gpt-4.1"
  "GRADER_MODEL"    = "gpt-4.1"
}

if ($RouterAI) {
  $updates["OPENAI_BASE_URL"] = "https://routerai.ru/api/v1"
  $updates["ROLE_MODEL"] = "sber/gigachat-3-pro"
  $updates["GRADER_MODEL"] = "sber/gigachat-3.5-ultra"
}

$lines = [IO.File]::ReadAllLines($envPath)
$keys = @($updates.Keys)
$result = foreach ($line in $lines) {
  $name = ($line -split "=", 2)[0].Trim()
  if ($keys -contains $name) {
    continue
  }
  $line
}

foreach ($item in $updates.GetEnumerator()) {
  $result += "$($item.Key)=`"$($item.Value)`""
}

$backupPath = "$envPath.backup-" + (Get-Date -Format "yyyyMMdd-HHmmss")
Copy-Item -LiteralPath $envPath -Destination $backupPath
[IO.File]::WriteAllLines($envPath, $result, (New-Object System.Text.UTF8Encoding($false)))

Write-Host "Готово. Обновлён: $envPath"
Write-Host "Резервная копия: $backupPath"
Write-Host "Режим: $(if ($RouterAI) { 'RouterAI / GigaChat' } else { 'OpenAI' })"
Write-Host ""
Write-Host "Теперь перезапустите сервер и выполните:"
Write-Host "  npm run check:llm"

if ($Check) {
  Write-Host ""
  & npm run check:llm
}
