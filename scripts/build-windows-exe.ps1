# Builds the SelahCue Windows NSIS installer (.exe) locally on Windows.
# Prerequisites: Node.js 22+, Rust toolchain (rustup), and Visual Studio Build Tools (C++ workload).
$ErrorActionPreference = "Stop"

Write-Host "==> Checking prerequisites..." -ForegroundColor Cyan
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  throw "Node.js is required. Install Node.js 22+ from https://nodejs.org/"
}
if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
  throw "Rust (cargo) is required. Install via https://rustup.rs/"
}

Write-Host "==> Installing frontend dependencies..." -ForegroundColor Cyan
if (Test-Path "package-lock.json") {
  npm ci --legacy-peer-deps
} else {
  npm install --legacy-peer-deps --no-audit --no-fund
}

if (Get-Command wasm-pack -ErrorAction SilentlyContinue) {
  Write-Host "==> Building Rust WASM acceleration module..." -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path "public\wasm" | Out-Null
  wasm-pack build "crates\selahcue-wasm" --target web --release --out-dir "..\..\public\wasm" --out-name selahcue_wasm
  Remove-Item -Force -ErrorAction SilentlyContinue "public\wasm\.gitignore", "public\wasm\package.json"
} else {
  Write-Host "==> wasm-pack not found; continuing with built-in JS/SQLite WASM fallback." -ForegroundColor Yellow
}

Write-Host "==> Building web frontend..." -ForegroundColor Cyan
npm run build

Write-Host "==> Building Windows .exe installer (NSIS)..." -ForegroundColor Cyan
npx --yes @tauri-apps/cli@2 build --bundles nsis

$exe = Get-ChildItem -Path "target\release\bundle\nsis\*.exe" -ErrorAction SilentlyContinue | Select-Object -First 1
if ($exe) {
  Write-Host ""
  Write-Host "SUCCESS! Installer created at:" -ForegroundColor Green
  Write-Host "  $($exe.FullName)" -ForegroundColor Green
} else {
  Write-Host "Build completed. Check target\release\bundle\nsis\ for the generated .exe installer." -ForegroundColor Yellow
}
