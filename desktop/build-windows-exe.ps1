# GLORYFLOW AI — Windows Standalone 1-2 GB Installer Builder
# Run inside the extracted GLORYFLOW-AI-Windows-Builder folder in Windows PowerShell.

$ErrorActionPreference = "Stop"

function Assert-LastExitCode {
    param([string]$StepName)
    if ($LASTEXITCODE -ne 0) {
        throw "FAILED during '$StepName' (exit code $LASTEXITCODE). Please review the error above."
    }
}

# Verify Node.js & Python are installed
if (-not (Get-Command "node" -ErrorAction SilentlyContinue)) {
    throw "Node.js 20+ was not found on PATH. Install it from https://nodejs.org (LTS), reopen PowerShell, and re-run."
}
$PyCmd = $null
if (Get-Command "python" -ErrorAction SilentlyContinue) {
    $PyCmd = "python"
} elseif (Get-Command "py" -ErrorAction SilentlyContinue) {
    $PyCmd = "py"
} else {
    throw "Python 3.10–3.12 was not found on PATH. Install it from https://www.python.org (check 'Add python.exe to PATH'), reopen PowerShell, and re-run."
}

Write-Host "=== Step 1: Installing libraries & building app + server ===" -ForegroundColor Cyan
npm install --legacy-peer-deps
Assert-LastExitCode "npm install"

npm run build
Assert-LastExitCode "npm run build"

New-Item -ItemType Directory -Force -Path "dist-server" | Out-Null
npx --yes esbuild server.ts --bundle --platform=node --format=esm --outfile=dist-server/server.mjs --packages=external
Assert-LastExitCode "esbuild server bundle"

node desktop/ensure-whisper-models.mjs
Assert-LastExitCode "ensure built-in ONNX whisper models"

Write-Host "=== Step 2: Installing offline speech tools & downloading dual-stage Whisper AI models (~1.7 GB) ===" -ForegroundColor Cyan
New-Item -ItemType Directory -Force -Path "desktop/models/faster-whisper-base" | Out-Null
New-Item -ItemType Directory -Force -Path "desktop/models/faster-whisper-large-v3-turbo" | Out-Null
New-Item -ItemType Directory -Force -Path "desktop/sidecar-bin" | Out-Null

& $PyCmd -m pip install --upgrade pip
Assert-LastExitCode "pip upgrade"

& $PyCmd -m pip install "faster-whisper>=1.1.0" vosk websockets numpy huggingface_hub pyinstaller
Assert-LastExitCode "pip install whisper and vosk packages"

& $PyCmd desktop/download-whisper-models.py
Assert-LastExitCode "download dual-stage whisper models"

Write-Host "=== Step 3: Building standalone offline Whisper + Vosk sidecar (.exe) ===" -ForegroundColor Cyan
& $PyCmd -m PyInstaller --noconfirm --onedir --collect-all faster_whisper --collect-all ctranslate2 --collect-all vosk --hidden-import vosk --exclude-module tkinter --exclude-module matplotlib --exclude-module scipy --exclude-module PIL --exclude-module pytest --distpath "desktop/sidecar-bin" --name "whisper-sidecar" "desktop/whisper-sidecar.py"
Assert-LastExitCode "PyInstaller whisper-sidecar.exe"

Write-Host "=== Step 4: Packaging final GLORYFLOW AI Windows app & installer ===" -ForegroundColor Cyan
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm install --no-save --legacy-peer-deps electron electron-builder
Assert-LastExitCode "install electron and electron-builder"

node node_modules/electron-builder/cli.js --config desktop/electron-builder.yml --win --dir
Assert-LastExitCode "electron-builder unpacked directory build"

$iscc = Get-Command "ISCC.exe" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
if (-not $iscc -and (Test-Path "C:\Program Files (x86)\Inno Setup 6\ISCC.exe")) {
    $iscc = "C:\Program Files (x86)\Inno Setup 6\ISCC.exe"
}
if ($iscc) {
    & $iscc "desktop\gloryflow-installer.iss"
    Assert-LastExitCode "Inno Setup installer"
    Write-Host "SUCCESS! Your standalone ~1.6 GB installer is ready inside 'release\installer'." -ForegroundColor Green
} else {
    Write-Host "SUCCESS! Standalone app built in 'release\win-unpacked\GLORYFLOW AI.exe'. (Install Inno Setup 6 to also generate Setup.exe)" -ForegroundColor Green
}
