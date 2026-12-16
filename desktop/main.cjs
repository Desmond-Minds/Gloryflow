const { app, BrowserWindow, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let mainWindow = null;
let stageWindow = null;
let serverProcess = null;
let whisperProcess = null;

const APP_PORT = process.env.PORT || '3000';

function getAppRoot() {
  return path.resolve(__dirname, '..');
}

function getResourcesBase() {
  return app.isPackaged ? process.resourcesPath : getAppRoot();
}

function loadOrInitUserEnv(userDataDir) {
  const loaded = {};
  try {
    fs.mkdirSync(userDataDir, { recursive: true });
    const envFile = path.join(userDataDir, '.env');
    if (!fs.existsSync(envFile)) {
      fs.writeFileSync(
        envFile,
        [
          '# GLORYFLOW AI Desktop - Optional Cloud & Open-Source Local AI Config',
          '# Get Gemini key: https://aistudio.google.com/apikey',
          '# Get Hugging Face token (open-source FLUX.1 & Qwen2.5): https://huggingface.co/settings/tokens',
          '# Paste your key after the = sign, save this file, and restart GLORYFLOW AI.',
          '# Leave blank to run 100% offline with built-in Whisper + Sanctuary Art + Extractive Summarizer + Bibles + Hymns.',
          'GEMINI_API_KEY=',
          'HUGGINGFACE_API_KEY=',
          'OPENAI_API_KEY=',
          'DEEPGRAM_API_KEY=',
          'ASSEMBLYAI_API_KEY=',
          'AZURE_SPEECH_KEY=',
          '# Optional local open-source AI endpoints (100% offline):',
          '# OLLAMA_URL=http://127.0.0.1:11434',
          '# OLLAMA_MODEL=llama3.2',
          '# LOCAL_SD_URL=http://127.0.0.1:7860',
          '',
        ].join('\n'),
        'utf8'
      );
    }
    const raw = fs.readFileSync(envFile, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (key && val) loaded[key] = val;
    }
  } catch {
    // ignore env read errors
  }
  return loaded;
}

function startBackendServer() {
  const rootDir = getAppRoot();
  const userDataDir = app.getPath('userData');
  const userEnv = loadOrInitUserEnv(userDataDir);
  const bundledServer = path.join(rootDir, 'dist-server', 'server.mjs');
  if (fs.existsSync(bundledServer)) {
    // Runs inside Electron's built-in Node runtime — no external Node.js install required on the church PC
    serverProcess = spawn(process.execPath, [bundledServer], {
      cwd: rootDir,
      windowsHide: true,
      env: {
        ...process.env,
        ...userEnv,
        ELECTRON_RUN_AS_NODE: '1',
        PORT: APP_PORT,
        NODE_ENV: 'production',
        GLORYFLOW_DATA_DIR: userDataDir,
      },
      stdio: 'pipe',
    });
  } else {
    serverProcess = spawn('node', ['server.ts'], {
      cwd: rootDir,
      windowsHide: true,
      env: { ...process.env, ...userEnv, PORT: APP_PORT, NODE_ENV: 'production' },
      stdio: 'pipe',
    });
  }
  serverProcess.stdout?.on('data', (d) => process.stdout.write(d));
  serverProcess.stderr?.on('data', (d) => process.stderr.write(d));
}

function startOfflineWhisperSidecar() {
  const resBase = getResourcesBase();
  const candidateModels = [
    path.join(resBase, 'desktop', 'models', 'faster-whisper-base'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-small'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-medium'),
  ];
  const modelDir = candidateModels.find((dir) => fs.existsSync(dir));
  const compiledSidecar = path.join(resBase, 'desktop', 'sidecar-bin', 'whisper-sidecar.exe');
  const sidecarScript = path.join(__dirname, 'whisper-sidecar.py');

  const env = {
    ...process.env,
    GLORYFLOW_WHISPER_MODEL_DIR: modelDir || 'base.en',
  };

  if (fs.existsSync(compiledSidecar)) {
    whisperProcess = spawn(compiledSidecar, [], { cwd: getAppRoot(), windowsHide: true, env, stdio: 'pipe' });
  } else {
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
    whisperProcess = spawn(pythonCmd, [sidecarScript], { cwd: getAppRoot(), windowsHide: true, env, stdio: 'pipe' });
  }

  whisperProcess.stdout?.on('data', (d) => process.stdout.write(d));
  whisperProcess.stderr?.on('data', (d) => process.stderr.write(d));
  whisperProcess.on('error', (err) => {
    console.warn('[Desktop] Offline Whisper sidecar could not start:', err.message);
  });
}

function createWindows() {
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 920,
    backgroundColor: '#0B0D11',
    title: 'GLORYFLOW AI — Sanctuary Media Director',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  mainWindow.loadURL(`http://127.0.0.1:${APP_PORT}/`);

  // Automatically open fullscreen projection output on external projector/second display if connected
  const displays = screen.getAllDisplays();
  const externalDisplay = displays.find((d) => d.bounds.x !== 0 || d.bounds.y !== 0);
  if (externalDisplay) {
    stageWindow = new BrowserWindow({
      x: externalDisplay.bounds.x,
      y: externalDisplay.bounds.y,
      width: externalDisplay.bounds.width,
      height: externalDisplay.bounds.height,
      fullscreen: true,
      frame: false,
      backgroundColor: '#000000',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });
    stageWindow.loadURL(`http://127.0.0.1:${APP_PORT}/?output=stage`);
  }

  mainWindow.on('closed', () => {
    if (stageWindow && !stageWindow.isDestroyed()) stageWindow.close();
    app.quit();
  });
}

app.whenReady().then(() => {
  startBackendServer();
  startOfflineWhisperSidecar();
  setTimeout(createWindows, 1800);
});

app.on('will-quit', () => {
  serverProcess?.kill();
  whisperProcess?.kill();
});
