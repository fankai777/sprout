param([switch]$Production)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path -LiteralPath '.env')) { Copy-Item -LiteralPath '.env.example' -Destination '.env' }
if (-not (Test-Path -LiteralPath 'node_modules')) {
    Write-Host 'Install dependencies with pnpm install (or npm install) first.'
    exit 1
}
if ($Production) {
    & node node_modules/vite/bin/vite.js build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    & node --env-file-if-exists=.env server/index.mjs --production
} else {
    & node --env-file-if-exists=.env server/index.mjs
}
