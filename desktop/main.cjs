const { app, BrowserWindow, Menu, ipcMain, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let mainWindow = null;
let stageWindow = null;
let serverProcess = null;
let whisperProcess = null;

const APP_PORT = process.env.PORT || '3000';

const DEFAULT_ENV_ENTRIES = [
  { key: 'GEMINI_API_KEY', line: 'GEMINI_API_KEY=' },
  { key: 'HUGGINGFACE_API_KEY', line: 'HUGGINGFACE_API_KEY=' },
  { key: 'OPENAI_API_KEY', line: 'OPENAI_API_KEY=' },
  { key: 'DEEPGRAM_API_KEY', line: 'DEEPGRAM_API_KEY=' },
  { key: 'ASSEMBLYAI_API_KEY', line: 'ASSEMBLYAI_API_KEY=' },
  { key: 'AZURE_SPEECH_KEY', line: 'AZURE_SPEECH_KEY=' },
  { key: 'OLLAMA_URL', line: '# OLLAMA_URL=http://127.0.0.1:11434' },
  { key: 'OLLAMA_MODEL', line: '# OLLAMA_MODEL=qwen2.5:7b' },
  { key: 'LOCAL_SD_URL', line: '# LOCAL_SD_URL=http://127.0.0.1:7860' },
  { key: 'GLORYFLOW_WHISPER_LANG', line: '# GLORYFLOW_WHISPER_LANG=en' },
];

function getAppRoot() {
  return path.resolve(__dirname, '..');
}

function getResourcesBase() {
  return app.isPackaged ? process.resourcesPath : getAppRoot();
}

function getUserEnvPath() {
  return path.join(app.getPath('userData'), '.env');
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
          '# Paste your key right after the = sign (no spaces), save this file, then click Reload Config in Settings (or restart).',
          '# Leave blank to run 100% offline with bundled Dual-Stage Whisper + Sanctuary Art + Extractive Summarizer + Bibles + Hymns.',
          ...DEFAULT_ENV_ENTRIES.map((e) => e.line),
          '',
        ].join('\n'),
        'utf8'
      );
    } else {
      // Append any newly added keys to an existing .env without overwriting user values
      const existing = fs.readFileSync(envFile, 'utf8');
      const missing = DEFAULT_ENV_ENTRIES.filter(
        (entry) => !new RegExp(`^\\s*#?\\s*${entry.key}\\s*=`, 'm').test(existing)
      );
      if (missing.length > 0) {
        const suffix = (existing.endsWith('\n') ? '' : '\n') + missing.map((m) => m.line).join('\n') + '\n';
        fs.appendFileSync(envFile, suffix, 'utf8');
      }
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

function startBackendServer(userDataDir, userEnv) {
  const rootDir = getAppRoot();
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
      env: {
        ...process.env,
        ...userEnv,
        PORT: APP_PORT,
        NODE_ENV: 'production',
        GLORYFLOW_DATA_DIR: userDataDir,
      },
      stdio: 'pipe',
    });
  }
  serverProcess.stdout?.on('data', (d) => process.stdout.write(d));
  serverProcess.stderr?.on('data', (d) => process.stderr.write(d));
}

function startOfflineWhisperSidecar(userEnv) {
  const resBase = getResourcesBase();
  const accurateCandidates = [
    path.join(resBase, 'desktop', 'models', 'faster-whisper-large-v3-turbo'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-medium'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-medium.en'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-small'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-base'),
  ];
  const fastCandidates = [
    path.join(resBase, 'desktop', 'models', 'faster-whisper-base'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-small'),
  ];
  const modelDir = accurateCandidates.find((dir) => fs.existsSync(dir));
  const fastModelDir = fastCandidates.find((dir) => fs.existsSync(dir));
  const compiledSidecar = path.join(resBase, 'desktop', 'sidecar-bin', 'whisper-sidecar.exe');
  const sidecarScript = path.join(__dirname, 'whisper-sidecar.py');

  const env = {
    ...process.env,
    GLORYFLOW_WHISPER_MODEL_DIR: modelDir || 'large-v3-turbo',
    GLORYFLOW_WHISPER_FAST_MODEL_DIR: fastModelDir || 'base',
    GLORYFLOW_WHISPER_LANG: userEnv.GLORYFLOW_WHISPER_LANG || process.env.GLORYFLOW_WHISPER_LANG || 'en',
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

async function openUserEnvFile() {
  const userDataDir = app.getPath('userData');
  loadOrInitUserEnv(userDataDir);
  const envFile = getUserEnvPath();
  const errMsg = await shell.openPath(envFile);
  if (errMsg && process.platform === 'win32') {
    // Fallback to Notepad if Windows has no default app bound to .env files
    spawn('notepad.exe', [envFile], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, path: envFile };
  }
  return { ok: !errMsg, path: envFile, error: errMsg || undefined };
}

function setupMenuAndIpc() {
  ipcMain.handle('gloryflow:open-env-file', async () => openUserEnvFile());
  ipcMain.handle('gloryflow:open-env-folder', async () => {
    const userDataDir = app.getPath('userData');
    loadOrInitUserEnv(userDataDir);
    const envFile = getUserEnvPath();
    shell.showItemInFolder(envFile);
    return { ok: true, path: envFile };
  });

  const template = [
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'Config',
      submenu: [
        {
          label: 'Open .env Config File (API Keys & Local AI)',
          click: () => {
            void openUserEnvFile();
          },
        },
        {
          label: 'Open Config Folder',
          click: () => {
            const userDataDir = app.getPath('userData');
            loadOrInitUserEnv(userDataDir);
            shell.showItemInFolder(getUserEnvPath());
          },
        },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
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
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // Open external API key & open-source download links in the user's system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith(`http://127.0.0.1:${APP_PORT}`) || url.startsWith(`http://localhost:${APP_PORT}`)) {
      return { action: 'allow' };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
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
  const userDataDir = app.getPath('userData');
  const userEnv = loadOrInitUserEnv(userDataDir);
  setupMenuAndIpc();
  startBackendServer(userDataDir, userEnv);
  startOfflineWhisperSidecar(userEnv);
  setTimeout(createWindows, 1800);
});

app.on('will-quit', () => {
  serverProcess?.kill();
  whisperProcess?.kill();
});
