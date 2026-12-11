$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Test-Path "node_modules")) {
  Write-Host "Installing dependencies..." -ForegroundColor Cyan
  npm install
}

if (-not (Test-Path "dist")) {
  Write-Host "Building frontend..." -ForegroundColor Cyan
  npm run build
}

$port = if ($env:PORT) { $env:PORT } else { "4321" }
$url = "http://127.0.0.1:$port"

Write-Host "Starting ModelMesh at $url ..." -ForegroundColor Green
Start-Job -ScriptBlock {
  param($targetUrl)
  Start-Sleep -Seconds 2
  Start-Process $targetUrl
} -ArgumentList $url | Out-Null

npm start
