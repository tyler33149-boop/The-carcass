# Start Carcass on this machine, offline, from a PowerShell or cmd prompt.
#   powershell -ExecutionPolicy Bypass -File .\start-offline.ps1
# The thinking comes from a local model server (Ollama by default). See OFFLINE.md.
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not $env:CARCASS_DATA_DIR) { $env:CARCASS_DATA_DIR = Join-Path $PSScriptRoot "data" }
$env:CARCASS_OFFLINE = "1"
$env:CARCASS_PROVIDER = "local"
if (-not $env:CARCASS_LOCAL_BASE_URL) { $env:CARCASS_LOCAL_BASE_URL = "http://127.0.0.1:11434/v1" }
if (-not $env:CARCASS_LOCAL_MODEL) { $env:CARCASS_LOCAL_MODEL = "llama3.1:8b" }
if (-not $env:CARCASS_MAX_WEB_USES) { $env:CARCASS_MAX_WEB_USES = "0" }
# Bound to 127.0.0.1 below, so nothing off this machine can reach it: no login needed.
$env:CARCASS_ALLOW_ANONYMOUS_OWNER = "1"
$env:CARCASS_BOOTSTRAP = "1"

$py = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $py)) { $py = "python" }

Write-Host ""
Write-Host "  CARCASS - offline mode" -ForegroundColor Green
Write-Host "  station:  http://127.0.0.1:8787"
Write-Host "  brain:    $env:CARCASS_LOCAL_MODEL at $env:CARCASS_LOCAL_BASE_URL"
Write-Host "  data:     $env:CARCASS_DATA_DIR"
Write-Host "  Ctrl+C to stop."
Write-Host ""

Start-Process "http://127.0.0.1:8787"
& $py -m uvicorn carcass.app:app --host 127.0.0.1 --port 8787
