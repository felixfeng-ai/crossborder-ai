param(
  [string]$AppId = "com.veyaship.agent",
  [string]$DatabaseUrl = "",
  [switch]$SkipNative
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$OutputEncoding = [System.Text.Encoding]::UTF8
$env:PYTHONUTF8 = "1"
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
$DataPath = Join-Path $PSScriptRoot "test-data.json"
$BackendDir = Join-Path $RepoRoot "backend"
$MobileDir = Join-Path $RepoRoot "mobile"

if (-not (Test-Path -LiteralPath $DataPath)) {
  throw "Missing fixed E2E data: $DataPath"
}

$Data = Get-Content -Raw -Encoding UTF8 -LiteralPath $DataPath | ConvertFrom-Json

if (-not $DatabaseUrl) {
  $TempDir = [System.IO.Path]::GetTempPath()
  $DbFile = Join-Path $TempDir ("mobile-e2e-" + [guid]::NewGuid().ToString("N") + ".db")
  $DatabaseUrl = "sqlite+aiosqlite:///$($DbFile -replace '\\','/')"
}

Write-Host "[1/4] Seed isolated E2E data"
$SeedOutput = & python (Join-Path $BackendDir "scripts\seed_mobile_e2e.py") `
  --database-url $DatabaseUrl `
  --reset
if ($LASTEXITCODE -ne 0) {
  throw "E2E data seeding failed"
}
$Seed = $SeedOutput | ConvertFrom-Json

Write-Host "[2/4] Run backend P0 contract tests"
Push-Location $BackendDir
try {
  & python -m pytest tests/test_mobile_production_p0.py -q
  if ($LASTEXITCODE -ne 0) {
    throw "Backend P0 contract tests failed"
  }
} finally {
  Pop-Location
}

Write-Host "[3/4] Run mobile pure logic tests"
Push-Location $MobileDir
try {
  & npm test -- --run `
    src/notifications/deepLink.test.ts `
    src/features/agent/submission.test.ts `
    src/features/time/workspace-time.test.ts `
    src/storage/offline-cache.test.ts `
    src/features/updates/version.test.ts
  if ($LASTEXITCODE -ne 0) {
    throw "Mobile pure logic tests failed"
  }
} finally {
  Pop-Location
}

Write-Host "[4/4] Native Maestro flows"
$Maestro = Get-Command maestro -ErrorAction SilentlyContinue
if ($SkipNative -or -not $Maestro) {
  $Reason = if ($SkipNative) { "-SkipNative was requested" } else { "Maestro or a device/emulator is unavailable" }
  Write-Warning "Native flows skipped: $Reason. Backend and mobile logic gates have run."
  exit 0
}

$Flows = Get-ChildItem -LiteralPath (Join-Path $PSScriptRoot "maestro") -Filter "*.yaml" |
  Sort-Object Name
if (-not $Flows) {
  throw "No Maestro flows found"
}

$CommonEnv = @(
  "-e", "APP_ID=$AppId",
  "-e", "STANDARD_EMAIL=$($Seed.standardEmail)",
  "-e", "STANDARD_PASSWORD=$($Seed.standardPassword)",
  "-e", "LOW_EMAIL=$($Seed.lowEmail)",
  "-e", "LOW_PASSWORD=$($Seed.lowPassword)",
  "-e", "RESET_EMAIL=$($Seed.resetEmail)",
  "-e", "RESET_TOKEN=$($Seed.resetToken)",
  "-e", "WORKSPACE_ID=$($Seed.workspaceId)",
  "-e", "PRIMARY_WORK_ITEM_ID=$($Seed.primaryWorkItemId)",
  "-e", "FOLLOW_UP_TURN_ID=$($Seed.followUpTurnId)",
  "-e", "AGENT_INPUT=$($Data.agent.sufficientInput)",
  "-e", "BLOCKED_INPUT=$($Data.agent.blockedInput)",
  "-e", "CANCEL_MARKER=$($Data.agent.cancelMarker)",
  "-e", "FOLLOW_UP_INPUT=$($Data.agent.followUpInput)",
  "-e", "NEW_PASSWORD=$($Data.passwordReset.newPassword)"
)

foreach ($Flow in $Flows) {
  Write-Host "Running Maestro: $($Flow.Name)"
  & maestro test @CommonEnv $Flow.FullName
  if ($LASTEXITCODE -ne 0) {
    throw "Maestro flow failed: $($Flow.Name)"
  }
}

Write-Host "Mobile E2E passed."
