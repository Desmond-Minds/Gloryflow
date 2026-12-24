const { app, BrowserWindow, Menu, desktopCapturer, dialog, ipcMain, powerSaveBlocker, screen, session, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const net = require('net');
const { execFile, spawn } = require('child_process');
const { createDesktopUpdater } = require('./autoUpdater.cjs');

let mainWindow = null;
let stageWindow = null;
let serverProcess = null;
let desktopUpdater = null;
let updateCheckTimer = null;
let serverStderrTail = '';
let serverExitedEarly = false;
let serverExitCode = null;
let whisperProcess = null;
let whisperDeferredTimer = null;
let osSpeechProcess = null;
let osSpeechBuffer = '';
let osSpeechSawError = false;
let whisperRestartTimer = null;
let whisperStartedAt = 0;
let whisperRestartTimestamps = [];
let cachedUserEnv = {};
let isQuitting = false;
let powerBlockerId = null;
let activeStageDisplayId = null;
let userDismissedDisplayId = null;
let reconcileTimer = null;
let displayConfig = { autoOpenStage: true, preferredDisplayId: null };
let pendingDesktopAudioSelection = null;

let APP_PORT = process.env.PORT || '3000';

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

const DEFAULT_ENV_ENTRIES = [
  { key: 'GEMINI_API_KEY', line: 'GEMINI_API_KEY=' },
  { key: 'HUGGINGFACE_API_KEY', line: 'HUGGINGFACE_API_KEY=' },
  { key: 'OPENAI_API_KEY', line: 'OPENAI_API_KEY=' },
  { key: 'DEEPGRAM_API_KEY', line: 'DEEPGRAM_API_KEY=' },
  { key: 'ASSEMBLYAI_API_KEY', line: 'ASSEMBLYAI_API_KEY=' },
  { key: 'AZURE_SPEECH_KEY', line: 'AZURE_SPEECH_KEY=' },
  { key: 'AZURE_SPEECH_REGION', line: '# AZURE_SPEECH_REGION=eastus' },
  { key: 'OLLAMA_URL', line: '# OLLAMA_URL=http://127.0.0.1:11434' },
  { key: 'OLLAMA_MODEL', line: '# OLLAMA_MODEL=qwen2.5:7b' },
  { key: 'LOCAL_SD_URL', line: '# LOCAL_SD_URL=http://127.0.0.1:7860' },
  { key: 'COMFYUI_URL', line: '# COMFYUI_URL=http://127.0.0.1:8188' },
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

function getDisplayConfigPath() {
  return path.join(app.getPath('userData'), 'display-config.json');
}

function loadDisplayConfig() {
  try {
    const file = getDisplayConfigPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      displayConfig = {
        autoOpenStage: parsed.autoOpenStage !== false,
        preferredDisplayId:
          typeof parsed.preferredDisplayId === 'string' && parsed.preferredDisplayId.trim()
            ? parsed.preferredDisplayId.trim()
            : null,
      };
    }
  } catch {
    displayConfig = { autoOpenStage: true, preferredDisplayId: null };
  }
}

function saveDisplayConfig() {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getDisplayConfigPath(), JSON.stringify(displayConfig, null, 2), 'utf8');
  } catch {
    // ignore config write errors
  }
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
      const existing = fs.readFileSync(envFile, 'utf8');
      const missing = DEFAULT_ENV_ENTRIES.filter(
        (entry) => !new RegExp(`^\\s*#?\\s*${entry.key}\\s*=`, 'm').test(existing)
      );
      if (missing.length > 0) {
        const suffix =
          (existing.endsWith('\n') ? '' : '\n') + missing.map((m) => m.line).join('\n') + '\n';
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

function attachSafePipeDrain(child) {
  const drain = (chunk, isErr) => {
    if (app.isPackaged) return; // Discard in packaged GUI app so missing Windows console never causes EPIPE/block
    try {
      const target = isErr ? process.stderr : process.stdout;
      if (target && target.writable && !target.destroyed) {
        target.write(chunk);
      }
    } catch {
      // Ignore EPIPE / EBADF on detached Windows consoles
    }
  };
  child.stdout?.on('data', (d) => drain(d, false));
  child.stderr?.on('data', (d) => drain(d, true));
  child.stdout?.on('error', () => {});
  child.stderr?.on('error', () => {});
}

function appendStartupLog(line) {
  try {
    const logDir = app.getPath('userData');
    fs.mkdirSync(logDir, { recursive: true });
    const logFile = path.join(logDir, 'startup.log');
    fs.appendFileSync(logFile, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
  } catch {
    // ignore log errors
  }
}

function findAvailablePort(preferredPort) {
  const startPort = Number(preferredPort) || 3000;
  const checkPort = (port) =>
    new Promise((resolve) => {
      const srv = net.createServer();
      srv.unref();
      srv.on('error', () => resolve(false));
      srv.listen(port, '127.0.0.1', () => {
        srv.close(() => resolve(true));
      });
    });
  return (async () => {
    for (let p = startPort; p < startPort + 25; p++) {
      if (await checkPort(p)) return String(p);
    }
    return String(startPort);
  })();
}

function waitForBackendReady(port, timeoutMs = 45000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const probe = () => {
      if (isQuitting) {
        resolve({ ok: false, reason: 'quitting' });
        return;
      }
      if (serverExitedEarly) {
        resolve({
          ok: false,
          reason: `Local backend exited early (code=${serverExitCode}). ${serverStderrTail.trim().slice(-400)}`,
        });
        return;
      }
      const req = http.get(
        {
          hostname: '127.0.0.1',
          port: Number(port),
          path: '/',
          timeout: 1500,
        },
        (res) => {
          res.resume();
          if (res.statusCode && res.statusCode < 500) {
            resolve({ ok: true });
          } else if (Date.now() < deadline) {
            setTimeout(probe, 200);
          } else {
            resolve({ ok: false, reason: `Backend returned HTTP ${res.statusCode}` });
          }
        }
      );
      req.on('error', () => {
        if (Date.now() < deadline) {
          setTimeout(probe, 180);
        } else {
          resolve({
            ok: false,
            reason: `Timed out waiting for local server on port ${port}. ${serverStderrTail.trim().slice(-300)}`,
          });
        }
      });
      req.on('timeout', () => {
        req.destroy();
      });
    };
    probe();
  });
}

function startBackendServer(userDataDir, userEnv) {
  const rootDir = getAppRoot();
  const resBase = getResourcesBase();
  const bundledServer = path.join(rootDir, 'dist-server', 'server.mjs');
  serverStderrTail = '';
  serverExitedEarly = false;
  serverExitCode = null;
  appendStartupLog(`Starting backend on port ${APP_PORT} (bundled=${fs.existsSync(bundledServer)})`);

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
        GLORYFLOW_RESOURCES_DIR: resBase,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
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
        GLORYFLOW_RESOURCES_DIR: resBase,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }
  serverProcess.stderr?.on('data', (chunk) => {
    const txt = String(chunk || '');
    serverStderrTail = (serverStderrTail + txt).slice(-2000);
    if (txt.trim()) appendStartupLog(`[server stderr] ${txt.trim().slice(0, 400)}`);
  });
  serverProcess.on('error', (err) => {
    serverExitedEarly = true;
    serverStderrTail = `${serverStderrTail}\n${err.message}`.slice(-2000);
    appendStartupLog(`[server spawn error] ${err.message}`);
  });
  serverProcess.on('exit', (code, signal) => {
    serverExitCode = code;
    if (!isQuitting) {
      serverExitedEarly = true;
      appendStartupLog(`[server exit] code=${code} signal=${signal}`);
    }
  });
  attachSafePipeDrain(serverProcess);
}

function scheduleWhisperRestart() {
  if (isQuitting) return;
  if (whisperRestartTimer) {
    clearTimeout(whisperRestartTimer);
    whisperRestartTimer = null;
  }
  const now = Date.now();
  // Reset restart counter if sidecar ran stably for at least 5 minutes
  if (whisperStartedAt > 0 && now - whisperStartedAt > 5 * 60 * 1000) {
    whisperRestartTimestamps = [];
  }
  whisperRestartTimestamps = whisperRestartTimestamps.filter((t) => now - t < 60 * 60 * 1000);
  if (whisperRestartTimestamps.length >= 20) {
    console.warn('[Desktop] Offline Whisper sidecar restarted too many times this hour; pausing auto-restart.');
    return;
  }
  whisperRestartTimestamps.push(now);
  const attempt = whisperRestartTimestamps.length;
  const delayMs = attempt === 1 ? 2000 : attempt === 2 ? 5000 : attempt <= 4 ? 10000 : 20000;
  whisperRestartTimer = setTimeout(() => {
    whisperRestartTimer = null;
    if (!isQuitting) startOfflineWhisperSidecar(cachedUserEnv);
  }, delayMs);
}

let preferredOfflineSttModelId = '';

function getOfflineSttConfigPath() {
  return path.join(app.getPath('userData'), 'offline-stt-config.json');
}

function loadPreferredOfflineSttModelId() {
  try {
    const file = getOfflineSttConfigPath();
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (typeof parsed.preferredOfflineSttModelId === 'string') {
        return parsed.preferredOfflineSttModelId.trim();
      }
    }
  } catch {
    // ignore
  }
  return '';
}

function savePreferredOfflineSttModelId(modelId) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(
      getOfflineSttConfigPath(),
      JSON.stringify({ preferredOfflineSttModelId: modelId || '' }, null, 2),
      'utf8'
    );
  } catch {
    // ignore
  }
}

function startOfflineWhisperSidecar(userEnv, preferredModelId) {
  cachedUserEnv = userEnv || cachedUserEnv || {};
  if (typeof preferredModelId === 'string' && preferredModelId.trim()) {
    preferredOfflineSttModelId = preferredModelId.trim();
    savePreferredOfflineSttModelId(preferredOfflineSttModelId);
  } else if (!preferredOfflineSttModelId) {
    preferredOfflineSttModelId = loadPreferredOfflineSttModelId();
  }
  if (whisperProcess && !whisperProcess.killed) {
    try {
      whisperProcess.kill();
    } catch {
      // ignore
    }
    whisperProcess = null;
  }
  const resBase = getResourcesBase();
  const userModelsDir = path.join(app.getPath('userData'), 'models');
  const bundledPreviewModelsDir = path.join(getAppRoot(), 'data', 'models');
  const dirHasFiles = (dir) => {
    try {
      return fs.existsSync(dir) && fs.readdirSync(dir).some((name) => !name.startsWith('.'));
    } catch {
      return false;
    }
  };
  const modelFolderForId = (id) => {
    if (!id) return '';
    if (id === 'vosk-lightweight-stt') return 'vosk';
    if (id === 'whisper-cpp-standby') return 'whisper-cpp';
    return id.replace(/[^a-zA-Z0-9._-]/g, '-');
  };

  const preferredFolder = modelFolderForId(preferredOfflineSttModelId);
  const preferredDirs = preferredFolder
    ? [
        path.join(userModelsDir, preferredFolder),
        path.join(bundledPreviewModelsDir, preferredFolder),
        path.join(resBase, 'desktop', 'models', preferredFolder),
      ]
    : [];
  const selectedModelDir = preferredDirs.find(dirHasFiles) || '';

  // Scan ALL custom uploaded model subfolders under userModelsDir & bundledPreviewModelsDir so ANY user-uploaded
  // Faster-Whisper or Vosk model works regardless of what name/slot the user chose!
  const listAllModelSubdirs = (rootDir) => {
    try {
      if (!fs.existsSync(rootDir)) return [];
      return fs
        .readdirSync(rootDir, { withFileTypes: true })
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => path.join(rootDir, e.name))
        .filter(dirHasFiles);
    } catch {
      return [];
    }
  };
  const containsMarker = (dir, checkFn, depth = 0) => {
    if (depth > 2) return false;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const full = path.join(dir, e.name);
        if (e.isFile() && checkFn(e.name.toLowerCase(), full)) return true;
        if (e.isDirectory() && containsMarker(full, checkFn, depth + 1)) return true;
      }
    } catch {
      return false;
    }
    return false;
  };
  const isCt2Dir = (dir) => containsMarker(dir, (name) => name === 'model.bin');
  const isVoskDir = (dir) =>
    containsMarker(dir, (name) => name === 'final.mdl' || name === 'mfcc.conf' || name === 'model.conf');

  const allUserAndBundled = [
    ...preferredDirs.filter(dirHasFiles),
    ...listAllModelSubdirs(userModelsDir),
    ...listAllModelSubdirs(bundledPreviewModelsDir),
  ];

  const accurateCandidates = [
    ...preferredDirs,
    path.join(userModelsDir, 'faster-whisper-large-v3-turbo'),
    path.join(bundledPreviewModelsDir, 'faster-whisper-large-v3-turbo'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-large-v3-turbo'),
    path.join(userModelsDir, 'faster-whisper-medium'),
    path.join(bundledPreviewModelsDir, 'faster-whisper-medium'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-medium'),
    path.join(userModelsDir, 'faster-whisper-medium.en'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-medium.en'),
    path.join(userModelsDir, 'faster-whisper-small'),
    path.join(bundledPreviewModelsDir, 'faster-whisper-small'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-small'),
    path.join(userModelsDir, 'faster-whisper-base'),
    path.join(bundledPreviewModelsDir, 'faster-whisper-base'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-base'),
    ...allUserAndBundled.filter(isCt2Dir),
  ];
  const fastCandidates = [
    ...preferredDirs,
    path.join(userModelsDir, 'faster-whisper-base'),
    path.join(bundledPreviewModelsDir, 'faster-whisper-base'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-base'),
    path.join(userModelsDir, 'faster-whisper-small'),
    path.join(bundledPreviewModelsDir, 'faster-whisper-small'),
    path.join(resBase, 'desktop', 'models', 'faster-whisper-small'),
    path.join(userModelsDir, 'faster-whisper-medium'),
    path.join(userModelsDir, 'faster-whisper-large-v3-turbo'),
    ...allUserAndBundled.filter(isCt2Dir),
  ];
  const voskCandidates = [
    ...preferredDirs.filter(isVoskDir),
    ...allUserAndBundled.filter(isVoskDir),
    path.join(userModelsDir, 'vosk'),
    path.join(userModelsDir, 'vosk-lightweight-stt'),
    path.join(bundledPreviewModelsDir, 'vosk'),
    path.join(bundledPreviewModelsDir, 'vosk-lightweight-stt'),
    path.join(resBase, 'desktop', 'models', 'vosk'),
  ];
  const modelDir = accurateCandidates.find((d) => dirHasFiles(d) && isCt2Dir(d)) || accurateCandidates.find(dirHasFiles);
  const fastModelDir = fastCandidates.find((d) => dirHasFiles(d) && isCt2Dir(d)) || fastCandidates.find(dirHasFiles);
  const voskModelDir = voskCandidates.find(dirHasFiles) || '';
  const compiledSidecarOnedir = path.join(resBase, 'desktop', 'sidecar-bin', 'whisper-sidecar', 'whisper-sidecar.exe');
  const compiledSidecarOnefile = path.join(resBase, 'desktop', 'sidecar-bin', 'whisper-sidecar.exe');
  const compiledSidecar = fs.existsSync(compiledSidecarOnedir)
    ? compiledSidecarOnedir
    : compiledSidecarOnefile;
  const sidecarScript = path.join(__dirname, 'whisper-sidecar.py');

  const env = {
    ...process.env,
    PYTHONUNBUFFERED: '1',
    GLORYFLOW_SELECTED_MODEL_DIR: selectedModelDir,
    GLORYFLOW_WHISPER_MODEL_DIR: modelDir || 'large-v3-turbo',
    GLORYFLOW_WHISPER_FAST_MODEL_DIR: fastModelDir || 'base',
    GLORYFLOW_VOSK_MODEL_DIR: voskModelDir,
    GLORYFLOW_PREFERRED_OFFLINE_STT: preferredOfflineSttModelId || '',
    GLORYFLOW_WHISPER_LANG:
      cachedUserEnv.GLORYFLOW_WHISPER_LANG || process.env.GLORYFLOW_WHISPER_LANG || 'en',
  };

  whisperStartedAt = Date.now();
  let child = null;
  if (fs.existsSync(compiledSidecar)) {
    child = spawn(compiledSidecar, [], {
      cwd: path.dirname(compiledSidecar),
      windowsHide: true,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } else {
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
    child = spawn(pythonCmd, [sidecarScript], {
      cwd: getAppRoot(),
      windowsHide: true,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  }

  whisperProcess = child;
  attachSafePipeDrain(child);
  child.on('error', (err) => {
    console.warn('[Desktop] Offline Whisper sidecar could not start:', err.message);
  });
  child.on('exit', (code, signal) => {
    if (whisperProcess === child) {
      whisperProcess = null;
      if (!isQuitting) {
        console.warn(`[Desktop] Offline Whisper sidecar exited (code=${code}, signal=${signal}); scheduling restart.`);
        scheduleWhisperRestart();
      }
    }
  });
}

// ============================================================================
// EasyWorship-style External Display / HDMI Auto-Detection & Projector Lock
// ============================================================================

function getDisplaySnapshot() {
  const primary = screen.getPrimaryDisplay();
  const all = screen.getAllDisplays();
  const displays = all.map((d, idx) => ({
    id: String(d.id),
    label:
      d.label && d.label.trim()
        ? d.label.trim()
        : d.id === primary.id
        ? `Display ${idx + 1} (Primary)`
        : `Display ${idx + 1} (External / HDMI)`,
    width: d.bounds.width,
    height: d.bounds.height,
    x: d.bounds.x,
    y: d.bounds.y,
    isPrimary: d.id === primary.id,
    internal: Boolean(d.internal),
  }));
  return {
    displays,
    stageOpen: Boolean(stageWindow && !stageWindow.isDestroyed()),
    stageDisplayId: activeStageDisplayId,
    autoOpenStage: displayConfig.autoOpenStage,
    preferredDisplayId: displayConfig.preferredDisplayId,
  };
}

function emitDisplaysChanged() {
  const snapshot = getDisplaySnapshot();
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('gloryflow:displays-changed', snapshot);
    } catch {
      // ignore closed renderer
    }
  }
  return snapshot;
}

function resolveTargetProjectorDisplay(explicitDisplayId, allowPrimaryFallback = false) {
  const primary = screen.getPrimaryDisplay();
  const all = screen.getAllDisplays();

  if (explicitDisplayId) {
    const exact = all.find((d) => String(d.id) === String(explicitDisplayId));
    if (exact) return exact;
  }

  if (displayConfig.preferredDisplayId) {
    const pref = all.find((d) => String(d.id) === String(displayConfig.preferredDisplayId));
    if (pref && (pref.id !== primary.id || allowPrimaryFallback)) return pref;
  }

  const externalNonInternal = all.find((d) => d.id !== primary.id && !d.internal);
  if (externalNonInternal) return externalNonInternal;

  const anyExternal = all.find((d) => d.id !== primary.id);
  if (anyExternal) return anyExternal;

  return allowPrimaryFallback ? primary : null;
}

function keepMainWindowOffDisplay(projectorDisplay) {
  if (!mainWindow || mainWindow.isDestroyed() || !projectorDisplay) return;
  const primary = screen.getPrimaryDisplay();
  if (projectorDisplay.id === primary.id) return;
  try {
    const current = screen.getDisplayMatching(mainWindow.getBounds());
    if (current && current.id === projectorDisplay.id) {
      const wa = primary.workArea;
      const w = Math.min(1480, Math.max(960, wa.width - 40));
      const h = Math.min(920, Math.max(640, wa.height - 40));
      mainWindow.setBounds({
        x: wa.x + Math.max(0, Math.floor((wa.width - w) / 2)),
        y: wa.y + Math.max(0, Math.floor((wa.height - h) / 2)),
        width: w,
        height: h,
      });
    }
  } catch {
    // ignore bounds errors
  }
}

function lockStageWindowToDisplay(win, target, isSingleScreen) {
  try {
    if (win.isFullScreen()) {
      win.setFullScreen(false);
    }
    win.setBounds({
      x: target.bounds.x,
      y: target.bounds.y,
      width: target.bounds.width,
      height: target.bounds.height,
    });
    win.setSkipTaskbar(!isSingleScreen);
    win.setFocusable(isSingleScreen);
    if (!isSingleScreen) {
      win.setAlwaysOnTop(true, 'screen-saver');
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } else {
      win.setAlwaysOnTop(false);
    }
    win.setFullScreen(true);
    if (isSingleScreen) {
      win.show();
      win.focus();
    } else {
      win.showInactive();
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.focus();
      }
    }
  } catch (err) {
    console.warn('[Desktop] Failed to position stage window:', err.message);
  }
}

function openOrMoveStageWindow(explicitDisplayId = null, allowPrimaryFallback = false) {
  const target = resolveTargetProjectorDisplay(explicitDisplayId, allowPrimaryFallback);
  if (!target) {
    return { ok: false, reason: 'no_external_display', snapshot: emitDisplaysChanged() };
  }

  const primary = screen.getPrimaryDisplay();
  const isSingleScreen = screen.getAllDisplays().length <= 1 || target.id === primary.id;

  // Ensure the operator console stays on the primary screen so ONLY Stage Output is on HDMI
  if (!isSingleScreen) {
    keepMainWindowOffDisplay(target);
  }

  userDismissedDisplayId = null;
  activeStageDisplayId = String(target.id);

  if (stageWindow && !stageWindow.isDestroyed()) {
    lockStageWindowToDisplay(stageWindow, target, isSingleScreen);
    return { ok: true, snapshot: emitDisplaysChanged() };
  }

  const win = new BrowserWindow({
    x: target.bounds.x,
    y: target.bounds.y,
    width: target.bounds.width,
    height: target.bounds.height,
    frame: false,
    autoHideMenuBar: true,
    skipTaskbar: !isSingleScreen,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    focusable: isSingleScreen,
    fullscreenable: true,
    show: false,
    backgroundColor: '#000000',
    icon: path.join(__dirname, 'icon.png'),
    title: 'GLORYFLOW AI — Stage Output',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  win.setMenu(null);
  stageWindow = win;

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) {
      lockStageWindowToDisplay(win, target, isSingleScreen);
      emitDisplaysChanged();
    }
  });

  // Prevent stage window from stealing focus on external HDMI display
  win.on('focus', () => {
    if (!isSingleScreen && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.focus();
    }
  });

  win.on('closed', () => {
    if (stageWindow === win) {
      stageWindow = null;
      activeStageDisplayId = null;
    }
    emitDisplaysChanged();
  });

  win.loadURL(`http://127.0.0.1:${APP_PORT}/?output=stage`);
  return { ok: true, snapshot: emitDisplaysChanged() };
}

function closeStageWindow(markDismissed = true) {
  if (markDismissed && activeStageDisplayId) {
    userDismissedDisplayId = activeStageDisplayId;
  }
  if (stageWindow && !stageWindow.isDestroyed()) {
    stageWindow.destroy();
    stageWindow = null;
  }
  activeStageDisplayId = null;
  return { ok: true, snapshot: emitDisplaysChanged() };
}

function reconcileExternalDisplays() {
  const primary = screen.getPrimaryDisplay();
  const external = resolveTargetProjectorDisplay(null, false);

  if (external) {
    keepMainWindowOffDisplay(external);
    if (stageWindow && !stageWindow.isDestroyed()) {
      const currentTarget =
        resolveTargetProjectorDisplay(activeStageDisplayId, false) || external;
      activeStageDisplayId = String(currentTarget.id);
      lockStageWindowToDisplay(stageWindow, currentTarget, false);
    } else if (
      displayConfig.autoOpenStage &&
      userDismissedDisplayId !== String(external.id)
    ) {
      console.log(
        `[Desktop] External display detected (${external.label || external.id}, ${external.bounds.width}x${external.bounds.height}). Auto-opening Stage Output.`
      );
      openOrMoveStageWindow(String(external.id), false);
    } else {
      emitDisplaysChanged();
    }
  } else {
    // External HDMI display was unplugged — close stage output if it was targeting an external monitor
    if (
      stageWindow &&
      !stageWindow.isDestroyed() &&
      activeStageDisplayId &&
      activeStageDisplayId !== String(primary.id)
    ) {
      console.log('[Desktop] External display disconnected. Closing Stage Output window.');
      closeStageWindow(false);
    }
    userDismissedDisplayId = null;
    emitDisplaysChanged();
  }
}

function scheduleDisplayReconcile(delayMs = 650) {
  if (reconcileTimer) clearTimeout(reconcileTimer);
  reconcileTimer = setTimeout(() => {
    reconcileTimer = null;
    reconcileExternalDisplays();
  }, delayMs);
}

function attachDisplayWatchers() {
  screen.on('display-added', (_event, newDisplay) => {
    if (newDisplay && userDismissedDisplayId === String(newDisplay.id)) {
      userDismissedDisplayId = null;
    }
    scheduleDisplayReconcile(700);
  });
  screen.on('display-removed', () => {
    scheduleDisplayReconcile(400);
  });
  screen.on('display-metrics-changed', () => {
    scheduleDisplayReconcile(650);
  });
}

const LOCAL_AI_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const OLLAMA_MODEL_RE = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,120}$/;
const ALLOWED_DESKTOP_EXTS = {
  ollama: new Set(['.gguf', '.exe', '.zip', '.bin', '.modelfile']),
  stableDiffusion: new Set(['.safetensors', '.ckpt', '.pt', '.pth', '.zip', '.7z', '.bat', '.exe']),
};

function isValidTool(tool) {
  return tool === 'ollama' || tool === 'stableDiffusion';
}

function validateLoopbackUrl(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 200) return null;
  try {
    const u = new URL(trimmed);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    if (u.username || u.password) return null;
    if (!LOCAL_AI_LOOPBACK_HOSTS.has(u.hostname.toLowerCase())) return null;
    return `${u.protocol}//${u.host}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function getLocalAiConfigPath() {
  return path.join(app.getPath('userData'), 'local-ai-config.json');
}

function getManagedLocalAiDir(tool) {
  const sub = tool === 'ollama' ? 'ollama' : 'stable-diffusion';
  return path.resolve(app.getPath('userData'), 'local-ai', sub);
}

function detectInstalledOllamaExe() {
  const candidates = [];
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'));
    }
    if (process.env.ProgramFiles) {
      candidates.push(path.join(process.env.ProgramFiles, 'Ollama', 'ollama.exe'));
    }
    candidates.push(path.join(getManagedLocalAiDir('ollama'), 'ollama.exe'));
  } else {
    candidates.push('/usr/local/bin/ollama', '/opt/homebrew/bin/ollama', '/usr/bin/ollama');
  }
  for (const cand of candidates) {
    try {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
    } catch {
      // ignore
    }
  }
  return null;
}

function findSdLauncherInDir(rootDir) {
  if (!rootDir) return null;
  const directNames =
    process.platform === 'win32' ? ['run.bat', 'webui-user.bat', 'webui.bat'] : ['webui.sh', 'run.sh'];
  for (const name of directNames) {
    const p = path.join(rootDir, name);
    try {
      if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
    } catch {
      // ignore
    }
  }
  try {
    const entries = fs.readdirSync(rootDir, { withFileTypes: true }).slice(0, 30);
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const subDir = path.join(rootDir, entry.name);
      for (const name of directNames) {
        const p = path.join(subDir, name);
        try {
          if (fs.existsSync(p) && fs.statSync(p).isFile()) return p;
        } catch {
          // ignore
        }
      }
      const nestedWebui = path.join(subDir, 'webui', process.platform === 'win32' ? 'webui-user.bat' : 'webui.sh');
      try {
        if (fs.existsSync(nestedWebui) && fs.statSync(nestedWebui).isFile()) return nestedWebui;
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function defaultLocalAiConfig() {
  return {
    ollamaPath: detectInstalledOllamaExe(),
    ollamaUrl: 'http://127.0.0.1:11434',
    ollamaModel: '',
    sdPath: null,
    sdLauncherPath: null,
    sdUrl: 'http://127.0.0.1:7860',
    comfyUiUrl: 'http://127.0.0.1:8188',
    importedOllamaModels: [],
    importedSdModels: [],
  };
}

function loadLocalAiConfig() {
  const base = defaultLocalAiConfig();
  try {
    const file = getLocalAiConfigPath();
    if (!fs.existsSync(file)) return base;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    const ollamaPath =
      typeof parsed.ollamaPath === 'string' && fs.existsSync(parsed.ollamaPath)
        ? parsed.ollamaPath
        : base.ollamaPath;
    const sdPath =
      typeof parsed.sdPath === 'string' && fs.existsSync(parsed.sdPath) ? parsed.sdPath : null;
    const sdLauncherPath =
      typeof parsed.sdLauncherPath === 'string' && fs.existsSync(parsed.sdLauncherPath)
        ? parsed.sdLauncherPath
        : sdPath
        ? findSdLauncherInDir(sdPath)
        : null;
    return {
      ollamaPath,
      ollamaUrl: validateLoopbackUrl(parsed.ollamaUrl) || base.ollamaUrl,
      ollamaModel:
        typeof parsed.ollamaModel === 'string' && OLLAMA_MODEL_RE.test(parsed.ollamaModel.trim())
          ? parsed.ollamaModel.trim()
          : '',
      sdPath,
      sdLauncherPath,
      sdUrl: validateLoopbackUrl(parsed.sdUrl) || base.sdUrl,
      comfyUiUrl: validateLoopbackUrl(parsed.comfyUiUrl) || base.comfyUiUrl,
      importedOllamaModels: Array.isArray(parsed.importedOllamaModels)
        ? parsed.importedOllamaModels.filter((m) => m && typeof m.filePath === 'string').slice(0, 60)
        : [],
      importedSdModels: Array.isArray(parsed.importedSdModels)
        ? parsed.importedSdModels.filter((m) => m && typeof m.filePath === 'string').slice(0, 60)
        : [],
    };
  } catch {
    return base;
  }
}

function saveLocalAiConfig(cfg) {
  try {
    fs.mkdirSync(app.getPath('userData'), { recursive: true });
    fs.writeFileSync(getLocalAiConfigPath(), JSON.stringify(cfg, null, 2), 'utf8');
  } catch {
    // ignore write failure
  }
  return cfg;
}

function execFileAsync(cmd, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { ...options, shell: false }, (err, stdout, stderr) => {
      if (err) {
        err.stdout = stdout;
        err.stderr = stderr;
        reject(err);
      } else {
        resolve({ stdout, stderr });
      }
    });
  });
}

async function extractZipSafely(srcZip, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  if (process.platform === 'win32') {
    await execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Expand-Archive -LiteralPath $env:GLORYFLOW_ZIP_SRC -DestinationPath $env:GLORYFLOW_ZIP_DST -Force',
      ],
      {
        timeout: 600000,
        env: {
          ...process.env,
          GLORYFLOW_ZIP_SRC: srcZip,
          GLORYFLOW_ZIP_DST: dstDir,
        },
      }
    );
    return;
  }
  await execFileAsync('unzip', ['-o', '-q', srcZip, '-d', dstDir], { timeout: 600000 });
}

function safeModelSlug(filename) {
  const stem = path
    .basename(filename, path.extname(filename))
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 52);
  if (!stem || !/^[a-z0-9]/.test(stem)) return `gf-model-${Date.now().toString(36)}`;
  return stem;
}

function findFileNamed(rootDir, targetNames) {
  const wanted = new Set(targetNames.map((n) => n.toLowerCase()));
  const queue = [{ dir: rootDir, depth: 0 }];
  while (queue.length > 0) {
    const { dir, depth } = queue.shift();
    if (depth > 2) continue;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true }).slice(0, 60);
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile() && wanted.has(entry.name.toLowerCase())) return full;
      if (entry.isDirectory() && depth < 2) queue.push({ dir: full, depth: depth + 1 });
    }
  }
  return null;
}

async function importLocalAiPath(tool, rawPath) {
  if (!isValidTool(tool)) {
    return { ok: false, error: 'Invalid local AI tool.' };
  }
  if (typeof rawPath !== 'string' || !rawPath.trim() || /[\r\n\0]/.test(rawPath)) {
    return { ok: false, error: 'Invalid file or folder path.' };
  }
  const resolved = path.resolve(rawPath.trim());
  if (!fs.existsSync(resolved)) {
    return { ok: false, error: 'The selected file or folder could not be found.' };
  }
  const stat = fs.statSync(resolved);
  const cfg = loadLocalAiConfig();
  const managedDir = getManagedLocalAiDir(tool);
  fs.mkdirSync(managedDir, { recursive: true });

  if (tool === 'ollama') {
    if (stat.isDirectory()) {
      const exe = findFileNamed(resolved, process.platform === 'win32' ? ['ollama.exe'] : ['ollama']);
      if (!exe) {
        return {
          ok: false,
          error: 'Could not find ollama.exe inside that folder. Select OllamaSetup.exe, ollama.exe, or a .gguf model file.',
        };
      }
      cfg.ollamaPath = exe;
      saveLocalAiConfig(cfg);
      return { ok: true, config: cfg, message: `Linked Ollama executable from ${resolved}.` };
    }

    const base = path.basename(resolved);
    const ext = path.extname(base).toLowerCase();
    if (!ALLOWED_DESKTOP_EXTS.ollama.has(ext) && base.toLowerCase() !== 'ollama') {
      return {
        ok: false,
        error: 'Unsupported file for Ollama. Choose OllamaSetup.exe, ollama.exe, a .gguf model, or a .zip archive.',
      };
    }

    if (ext === '.exe') {
      if (base.toLowerCase() === 'ollama.exe') {
        cfg.ollamaPath = resolved;
        saveLocalAiConfig(cfg);
        return { ok: true, config: cfg, message: 'Linked ollama.exe. Click Launch Ollama to start it.' };
      }
      if (/^ollama.*\.exe$/i.test(base)) {
        const openErr = await shell.openPath(resolved);
        if (openErr) {
          return { ok: false, error: `Could not open installer: ${openErr}` };
        }
        return {
          ok: true,
          config: cfg,
          message:
            'Opened the Ollama installer. Finish the quick install, then click Refresh or Launch Ollama.',
        };
      }
      return {
        ok: false,
        error: 'For safety, only files named Ollama*.exe can be launched from here.',
      };
    }

    if (base.toLowerCase() === 'ollama') {
      cfg.ollamaPath = resolved;
      saveLocalAiConfig(cfg);
      return { ok: true, config: cfg, message: 'Linked Ollama executable.' };
    }

    if (ext === '.zip') {
      const dst = path.join(managedDir, 'extracted');
      try {
        await extractZipSafely(resolved, dst);
      } catch (err) {
        return { ok: false, error: `Failed to extract zip archive: ${err.message || 'unknown error'}` };
      }
      const exe = findFileNamed(dst, process.platform === 'win32' ? ['ollama.exe'] : ['ollama']);
      if (exe) cfg.ollamaPath = exe;
      saveLocalAiConfig(cfg);
      return {
        ok: true,
        config: cfg,
        message: exe
          ? 'Extracted and linked Ollama. Click Launch Ollama to start it.'
          : 'Extracted zip archive into the local Ollama folder.',
      };
    }

    // .gguf / .bin / .modelfile
    const modelName = safeModelSlug(base);
    const modelfilePath = path.join(managedDir, `${modelName}.Modelfile`);
    if (ext === '.modelfile') {
      fs.copyFileSync(resolved, modelfilePath);
    } else {
      fs.writeFileSync(modelfilePath, `FROM ${resolved}\n`, 'utf8');
    }

    const existing = cfg.importedOllamaModels.filter((m) => m.filePath !== resolved);
    existing.unshift({
      name: base,
      filePath: resolved,
      modelName,
      importedAt: new Date().toISOString(),
    });
    cfg.importedOllamaModels = existing.slice(0, 60);
    saveLocalAiConfig(cfg);

    const ollamaExe = cfg.ollamaPath || detectInstalledOllamaExe();
    if (ollamaExe) {
      cfg.ollamaPath = ollamaExe;
      try {
        await execFileAsync(ollamaExe, ['create', modelName, '-f', modelfilePath], {
          timeout: 180000,
        });
        cfg.ollamaModel = modelName;
        saveLocalAiConfig(cfg);
        return {
          ok: true,
          config: cfg,
          modelName,
          message: `Imported ${base} into Ollama as "${modelName}".`,
        };
      } catch {
        return {
          ok: true,
          config: cfg,
          modelName,
          message: `Saved ${base} (Modelfile created for "${modelName}"). Start Ollama first, then re-import to register it in Ollama.`,
        };
      }
    }

    return {
      ok: true,
      config: cfg,
      modelName,
      message: `Saved ${base} in GLORYFLOW AI. Link or install Ollama, click Launch Ollama, then re-select this file to register "${modelName}".`,
    };
  }

  // stableDiffusion
  if (stat.isDirectory()) {
    const launcher = findSdLauncherInDir(resolved);
    cfg.sdPath = resolved;
    if (launcher) cfg.sdLauncherPath = launcher;
    saveLocalAiConfig(cfg);
    return {
      ok: true,
      config: cfg,
      message: launcher
        ? `Linked Stable Diffusion folder and detected launcher (${path.basename(launcher)}).`
        : 'Linked Stable Diffusion folder. If needed, also select run.bat or webui-user.bat so GLORYFLOW AI can launch it.',
    };
  }

  const base = path.basename(resolved);
  const ext = path.extname(base).toLowerCase();
  if (!ALLOWED_DESKTOP_EXTS.stableDiffusion.has(ext)) {
    return {
      ok: false,
      error:
        'Unsupported file for Stable Diffusion. Choose a .zip archive, run.bat/webui-user.bat, or a .safetensors/.ckpt model checkpoint.',
    };
  }

  if (ext === '.7z') {
    return {
      ok: false,
      error:
        'Please extract this .7z archive first (right-click in Windows Explorer or use 7-Zip), then click Select Folder and pick the extracted Stable Diffusion Forge folder.',
    };
  }

  if (ext === '.bat' || ext === '.exe') {
    cfg.sdLauncherPath = resolved;
    cfg.sdPath = path.dirname(resolved);
    saveLocalAiConfig(cfg);
    return {
      ok: true,
      config: cfg,
      message: `Linked launcher ${base}. Click Launch Forge to start it with API mode enabled.`,
    };
  }

  if (ext === '.zip') {
    const stem = safeModelSlug(base);
    const dst = path.join(managedDir, stem);
    try {
      await extractZipSafely(resolved, dst);
    } catch (err) {
      return { ok: false, error: `Failed to extract zip archive: ${err.message || 'unknown error'}` };
    }
    const launcher = findSdLauncherInDir(dst);
    cfg.sdPath = dst;
    if (launcher) cfg.sdLauncherPath = launcher;
    saveLocalAiConfig(cfg);
    return {
      ok: true,
      config: cfg,
      message: launcher
        ? `Extracted Stable Diffusion archive and found ${path.basename(launcher)}.`
        : 'Extracted Stable Diffusion archive. Select run.bat or webui-user.bat inside the extracted folder if needed.',
    };
  }

  // .safetensors / .ckpt / .pt / .pth -> copy into Stable Diffusion models folder if linked
  let destModelsDir = path.join(managedDir, 'models');
  if (cfg.sdPath) {
    const candidates = [
      path.join(cfg.sdPath, 'webui', 'models', 'Stable-diffusion'),
      path.join(cfg.sdPath, 'models', 'Stable-diffusion'),
      path.join(path.dirname(cfg.sdPath), 'webui', 'models', 'Stable-diffusion'),
      path.join(path.dirname(cfg.sdPath), 'models', 'Stable-diffusion'),
    ];
    const hit = candidates.find((d) => {
      try {
        return fs.existsSync(d) && fs.statSync(d).isDirectory();
      } catch {
        return false;
      }
    });
    if (hit) destModelsDir = hit;
  }
  fs.mkdirSync(destModelsDir, { recursive: true });
  const destPath = path.join(destModelsDir, base);
  if (path.resolve(destPath) !== resolved) {
    try {
      await fs.promises.copyFile(resolved, destPath);
    } catch (err) {
      return { ok: false, error: `Failed to copy model file: ${err.message || 'unknown error'}` };
    }
  }

  const existing = cfg.importedSdModels.filter((m) => m.filePath !== destPath);
  existing.unshift({
    name: base,
    filePath: destPath,
    importedAt: new Date().toISOString(),
  });
  cfg.importedSdModels = existing.slice(0, 60);
  saveLocalAiConfig(cfg);

  // Best-effort refresh if Stable Diffusion WebUI / Forge is already running locally
  const sdUrl = validateLoopbackUrl(cfg.sdUrl);
  if (sdUrl && typeof fetch === 'function') {
    fetch(`${sdUrl}/sdapi/v1/refresh-checkpoints`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
    }).catch(() => {});
  }

  return {
    ok: true,
    config: cfg,
    message: `Copied ${base} into ${destModelsDir}.`,
  };
}

function launchLocalAi(tool) {
  if (!isValidTool(tool)) return { ok: false, error: 'Invalid tool.' };
  const cfg = loadLocalAiConfig();
  if (tool === 'ollama') {
    const exe = cfg.ollamaPath || detectInstalledOllamaExe();
    if (!exe || !fs.existsSync(exe)) {
      return {
        ok: false,
        error: 'Ollama is not linked yet. Upload or select OllamaSetup.exe or ollama.exe first.',
      };
    }
    try {
      const child = spawn(exe, ['serve'], {
        shell: false,
        detached: true,
        windowsHide: true,
        stdio: 'ignore',
      });
      child.unref();
      return { ok: true, message: 'Started Ollama in the background. Wait a few seconds and click Refresh.' };
    } catch (err) {
      return { ok: false, error: `Could not launch Ollama: ${err.message || 'unknown error'}` };
    }
  }

  const launcher = cfg.sdLauncherPath || (cfg.sdPath ? findSdLauncherInDir(cfg.sdPath) : null);
  if (!launcher || !fs.existsSync(launcher)) {
    return {
      ok: false,
      error:
        'Stable Diffusion launcher not found yet. Select the extracted Forge folder or run.bat / webui-user.bat first.',
    };
  }
  const ext = path.extname(launcher).toLowerCase();
  const cwd = path.dirname(launcher);
  try {
    const existingArgs = process.env.COMMANDLINE_ARGS || '';
    const cmdArgs = existingArgs.includes('--api') ? existingArgs : `${existingArgs} --api`.trim();
    if (process.platform === 'win32' && ext === '.bat') {
      const child = spawn('cmd.exe', ['/d', '/c', launcher], {
        cwd,
        shell: false,
        detached: true,
        stdio: 'ignore',
        env: { ...process.env, COMMANDLINE_ARGS: cmdArgs },
      });
      child.unref();
    } else if (ext === '.exe' || ext === '.sh') {
      const child = spawn(launcher, ['--api'], {
        cwd,
        shell: false,
        detached: true,
        stdio: 'ignore',
        env: { ...process.env, COMMANDLINE_ARGS: cmdArgs },
      });
      child.unref();
    } else {
      return { ok: false, error: 'Unsupported launcher file type.' };
    }
    return {
      ok: true,
      message: 'Launched Stable Diffusion with --api enabled. Wait for it to finish loading, then click Refresh.',
    };
  } catch (err) {
    return { ok: false, error: `Could not launch Stable Diffusion: ${err.message || 'unknown error'}` };
  }
}

async function openUserEnvFile() {
  const userDataDir = app.getPath('userData');
  loadOrInitUserEnv(userDataDir);
  const envFile = getUserEnvPath();
  const errMsg = await shell.openPath(envFile);
  if (errMsg && process.platform === 'win32') {
    spawn('notepad.exe', [envFile], { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, path: envFile };
  }
  return { ok: !errMsg, path: envFile, error: errMsg || undefined };
}

function isFromMainWindow(event) {
  return !mainWindow || mainWindow.isDestroyed() || event.sender === mainWindow.webContents;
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
  ipcMain.handle('gloryflow:get-displays', async () => getDisplaySnapshot());
  ipcMain.handle('gloryflow:open-stage-window', async (_event, payload) => {
    const displayId = payload?.displayId ?? null;
    const allowPrimaryFallback = Boolean(payload?.allowPrimaryFallback);
    return openOrMoveStageWindow(displayId, allowPrimaryFallback);
  });
  ipcMain.handle('gloryflow:close-stage-window', async () => closeStageWindow(true));
  ipcMain.handle('gloryflow:set-display-config', async (_event, patch) => {
    if (typeof patch?.autoOpenStage === 'boolean') {
      displayConfig.autoOpenStage = patch.autoOpenStage;
    }
    if (patch && 'preferredDisplayId' in patch) {
      displayConfig.preferredDisplayId =
        typeof patch.preferredDisplayId === 'string' && patch.preferredDisplayId.trim()
          ? patch.preferredDisplayId.trim()
          : null;
    }
    saveDisplayConfig();
    if (displayConfig.autoOpenStage) {
      userDismissedDisplayId = null;
      scheduleDisplayReconcile(150);
    }
    return { ok: true, snapshot: emitDisplaysChanged() };
  });
  ipcMain.handle('gloryflow:get-local-ai-config', async (event) => {
    if (!isFromMainWindow(event)) return defaultLocalAiConfig();
    return loadLocalAiConfig();
  });
  ipcMain.handle('gloryflow:select-local-ai-path', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const tool = payload?.tool;
    const mode = payload?.mode === 'folder' ? 'folder' : 'file';
    if (!isValidTool(tool)) return { ok: false, error: 'Invalid tool.' };
    const filters =
      tool === 'ollama'
        ? [
            { name: 'Ollama & Model Files', extensions: ['gguf', 'exe', 'zip', 'bin', 'modelfile'] },
            { name: 'All Files', extensions: ['*'] },
          ]
        : [
            {
              name: 'Stable Diffusion / Forge Files',
              extensions: ['safetensors', 'ckpt', 'pt', 'pth', 'zip', '7z', 'bat', 'exe'],
            },
            { name: 'All Files', extensions: ['*'] },
          ];
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title:
        mode === 'folder'
          ? tool === 'ollama'
            ? 'Select Ollama Folder'
            : 'Select Stable Diffusion / Forge Folder'
          : tool === 'ollama'
          ? 'Select Ollama Installer, Executable, or .gguf Model'
          : 'Select Stable Diffusion Archive, Launcher, or Model',
      properties: mode === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
      filters: mode === 'folder' ? undefined : filters,
    });
    if (result.canceled || !result.filePaths?.length) {
      return { ok: false, canceled: true, paths: [] };
    }
    return { ok: true, paths: result.filePaths };
  });
  ipcMain.handle('gloryflow:import-local-ai-path', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    return importLocalAiPath(payload?.tool, payload?.filePath);
  });
  ipcMain.handle('gloryflow:launch-local-ai', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    return launchLocalAi(payload?.tool);
  });
  ipcMain.handle('gloryflow:open-local-ai-folder', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const tool = payload?.tool;
    if (!isValidTool(tool)) return { ok: false, error: 'Invalid tool.' };
    const dir = getManagedLocalAiDir(tool);
    fs.mkdirSync(dir, { recursive: true });
    const errMsg = await shell.openPath(dir);
    return { ok: !errMsg, path: dir, error: errMsg || undefined };
  });
  ipcMain.handle('gloryflow:save-local-ai-config', async (event, patch) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const cfg = loadLocalAiConfig();
    if (patch?.ollamaUrl) {
      const v = validateLoopbackUrl(patch.ollamaUrl);
      if (!v) return { ok: false, error: 'Ollama URL must be a local address.' };
      cfg.ollamaUrl = v;
    }
    if (patch?.sdUrl) {
      const v = validateLoopbackUrl(patch.sdUrl);
      if (!v) return { ok: false, error: 'Stable Diffusion URL must be a local address.' };
      cfg.sdUrl = v;
    }
    if (patch?.comfyUiUrl) {
      const v = validateLoopbackUrl(patch.comfyUiUrl);
      if (!v) return { ok: false, error: 'ComfyUI URL must be a local address.' };
      cfg.comfyUiUrl = v;
    }
    if (patch && typeof patch.ollamaModel === 'string') {
      const m = patch.ollamaModel.trim();
      if (m && (!OLLAMA_MODEL_RE.test(m) || m.includes('..'))) {
        return { ok: false, error: 'Invalid Ollama model name.' };
      }
      cfg.ollamaModel = m;
    }
    saveLocalAiConfig(cfg);
    return { ok: true, config: cfg };
  });
  ipcMain.handle('gloryflow:remove-local-ai-model', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const tool = payload?.tool;
    const rawPath = payload?.filePath;
    if (!isValidTool(tool) || typeof rawPath !== 'string' || !rawPath.trim()) {
      return { ok: false, error: 'Invalid request.' };
    }
    const resolved = path.resolve(rawPath);
    const cfg = loadLocalAiConfig();
    if (tool === 'ollama') {
      cfg.importedOllamaModels = cfg.importedOllamaModels.filter((m) => path.resolve(m.filePath) !== resolved);
    } else {
      cfg.importedSdModels = cfg.importedSdModels.filter((m) => path.resolve(m.filePath) !== resolved);
    }
    // Only delete from disk if strictly inside GLORYFLOW AI's managed local-ai folder
    const managedRoot = path.resolve(app.getPath('userData'), 'local-ai');
    if (resolved.startsWith(managedRoot + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // ignore delete errors
      }
    }
    saveLocalAiConfig(cfg);
    return { ok: true, config: cfg };
  });

  ipcMain.handle('gloryflow:select-offline-model-path', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const mode = payload?.mode === 'folder' ? 'folder' : 'file';
    const result = await dialog.showOpenDialog(mainWindow || undefined, {
      title:
        mode === 'folder'
          ? 'Select Downloaded Offline Model Folder (Whisper, Vosk, etc.)'
          : 'Select Offline AI Model File(s) (.bin, .gguf, .onnx, .safetensors, .zip, .json)',
      properties: mode === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
      filters:
        mode === 'folder'
          ? undefined
          : [
              {
                name: 'AI Model Files & Archives',
                extensions: [
                  'bin',
                  'gguf',
                  'ggml',
                  'onnx',
                  'safetensors',
                  'ckpt',
                  'pt',
                  'pth',
                  'zip',
                  'json',
                  'txt',
                  'vocab',
                  'tiktoken',
                  'model',
                  'tflite',
                ],
              },
              { name: 'All Files', extensions: ['*'] },
            ],
    });
    if (result.canceled || !result.filePaths?.length) {
      return { ok: false, canceled: true, paths: [] };
    }
    return { ok: true, paths: result.filePaths };
  });

  ipcMain.handle('gloryflow:import-offline-model-path', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const rawId = typeof payload?.modelId === 'string' ? payload.modelId.trim() : '';
    const safeId = rawId.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^\.+/, '').slice(0, 64);
    const filePaths = Array.isArray(payload?.filePaths)
      ? payload.filePaths.filter((p) => typeof p === 'string' && p.trim() && !/[\r\n\0]/.test(p))
      : [];
    if (!safeId || filePaths.length === 0) {
      return { ok: false, error: 'Model ID and at least one file or folder are required.' };
    }
    const folderName =
      safeId === 'vosk-lightweight-stt'
        ? 'vosk'
        : safeId === 'whisper-cpp-standby'
        ? 'whisper-cpp'
        : safeId;
    const targetDir = path.join(app.getPath('userData'), 'models', folderName);
    fs.mkdirSync(targetDir, { recursive: true });
    let copiedCount = 0;

    try {
      for (const rawP of filePaths) {
        const src = path.resolve(rawP.trim());
        if (!fs.existsSync(src)) continue;
        const st = fs.statSync(src);
        if (st.isDirectory()) {
          fs.cpSync(src, targetDir, { recursive: true, force: true });
          copiedCount += 1;
        } else {
          const base = path.basename(src);
          const ext = path.extname(base).toLowerCase();
          if (ext === '.zip') {
            await extractZipSafely(src, targetDir);
            // Flatten if zip contained a single nested model folder
            const entries = fs.readdirSync(targetDir, { withFileTypes: true }).filter((e) => !e.name.startsWith('.'));
            if (entries.length === 1 && entries[0].isDirectory()) {
              const nested = path.join(targetDir, entries[0].name);
              const nestedFiles = fs.readdirSync(nested);
              if (
                nestedFiles.some(
                  (f) =>
                    f === 'model.bin' ||
                    f === 'config.json' ||
                    f === 'am' ||
                    f === 'conf' ||
                    f === 'graph' ||
                    f.endsWith('.bin') ||
                    f.endsWith('.onnx') ||
                    f.endsWith('.mdl')
                )
              ) {
                fs.cpSync(nested, targetDir, { recursive: true, force: true });
                fs.rmSync(nested, { recursive: true, force: true });
              }
            }
            copiedCount += 1;
          } else {
            fs.copyFileSync(src, path.join(targetDir, base));
            copiedCount += 1;
          }
        }
      }
      // Detect if imported folder is a Faster-Whisper or Vosk speech model (even if custom-named!)
      const hasSpeechMarker = (dir, depth = 0) => {
        if (depth > 2) return false;
        try {
          for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            if (e.name.startsWith('.')) continue;
            const full = path.join(dir, e.name);
            const low = e.name.toLowerCase();
            if (e.isFile() && (low === 'model.bin' || low === 'final.mdl' || low === 'model.conf' || low === 'mfcc.conf')) {
              return true;
            }
            if (e.isDirectory() && hasSpeechMarker(full, depth + 1)) return true;
          }
        } catch {
          return false;
        }
        return false;
      };
      const isSpeechModel = /whisper|vosk|stt|custom|speech/i.test(safeId) || hasSpeechMarker(targetDir);
      if (isSpeechModel) {
        whisperRestartTimestamps = [];
        startOfflineWhisperSidecar(cachedUserEnv, safeId);
      }
      return {
        ok: true,
        targetDir,
        copiedCount,
        message: isSpeechModel
          ? `Imported into ${safeId} and started the Offline Speech engine with it.`
          : `Imported ${copiedCount} item(s) into ${safeId}.`,
      };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Failed to import offline model.' };
    }
  });

  ipcMain.handle('gloryflow:open-offline-models-folder', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const rawId = typeof payload?.modelId === 'string' ? payload.modelId.trim() : '';
    const safeId = rawId ? rawId.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^\.+/, '').slice(0, 64) : '';
    const dir = safeId
      ? path.join(app.getPath('userData'), 'models', safeId)
      : path.join(app.getPath('userData'), 'models');
    fs.mkdirSync(dir, { recursive: true });
    const errMsg = await shell.openPath(dir);
    return { ok: !errMsg, path: dir, error: errMsg || undefined };
  });

  ipcMain.handle('gloryflow:restart-whisper-sidecar', async (event, preferredModelId) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    try {
      whisperRestartTimestamps = [];
      startOfflineWhisperSidecar(cachedUserEnv, typeof preferredModelId === 'string' ? preferredModelId : undefined);
      return { ok: true, message: 'Offline Whisper/Vosk sidecar restarted with selected model.' };
    } catch (err) {
      return { ok: false, error: err && err.message ? err.message : 'Could not restart Whisper sidecar.' };
    }
  });

  ipcMain.handle('gloryflow:os-speech-start', async (event) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    return startWindowsOsSpeech();
  });

  ipcMain.handle('gloryflow:os-speech-stop', async (event) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    stopWindowsOsSpeech();
    return { ok: true };
  });

  ipcMain.handle('gloryflow:get-desktop-audio-sources', async (event) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    try {
      const rawSources = await desktopCapturer.getSources({
        types: ['screen', 'window'],
        thumbnailSize: { width: 320, height: 180 },
        fetchWindowIcons: true,
      });
      const sources = rawSources
        .filter((s) => {
          const name = (s.name || '').trim();
          if (!name) return false;
          if (/^GLORYFLOW AI\s*[—-]\s*Stage Output$/i.test(name)) return false;
          return true;
        })
        .map((s) => ({
          id: s.id,
          name: s.name,
          type: s.id.startsWith('screen:') ? 'screen' : 'window',
          thumbnail: s.thumbnail && !s.thumbnail.isEmpty() ? s.thumbnail.toDataURL() : '',
          appIcon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : '',
        }));
      return { ok: true, platform: process.platform, sources };
    } catch (err) {
      return {
        ok: false,
        platform: process.platform,
        sources: [],
        error: err && err.message ? err.message : 'Could not enumerate open Windows audio sources.',
      };
    }
  });

  ipcMain.handle('gloryflow:select-desktop-audio-source', async (event, payload) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    const sourceId = typeof payload?.sourceId === 'string' ? payload.sourceId.trim().slice(0, 160) : '';
    const sourceName = typeof payload?.sourceName === 'string' ? payload.sourceName.trim().slice(0, 160) : '';
    const sourceType = payload?.sourceType === 'window' ? 'window' : 'screen';
    if (!sourceId) {
      return { ok: false, error: 'Please select a window or screen first.' };
    }
    pendingDesktopAudioSelection = {
      sourceId,
      sourceName,
      sourceType,
      selectedAt: Date.now(),
    };
    return { ok: true };
  });

  ipcMain.handle('gloryflow:updater-get-state', async (event) => {
    if (!isFromMainWindow(event)) return null;
    return desktopUpdater ? desktopUpdater.getState() : null;
  });
  ipcMain.handle('gloryflow:updater-check', async (event, opts) => {
    if (!isFromMainWindow(event)) return null;
    if (!desktopUpdater) return null;
    return desktopUpdater.checkForUpdates({ silent: Boolean(opts?.silent) });
  });
  ipcMain.handle('gloryflow:updater-install', async (event) => {
    if (!isFromMainWindow(event)) return null;
    if (!desktopUpdater) return null;
    return desktopUpdater.installUpdate();
  });
  ipcMain.handle('gloryflow:updater-save-config', async (event, patch) => {
    if (!isFromMainWindow(event)) return { ok: false, error: 'Unauthorized' };
    if (!desktopUpdater) return { ok: false, error: 'Updater not initialized.' };
    return desktopUpdater.saveUserConfig(patch || {});
  });

  const template = [
    { role: 'fileMenu' },
    { role: 'editMenu' },
    { role: 'viewMenu' },
    {
      label: 'Display',
      submenu: [
        {
          label: 'Send Stage Output to Projector / HDMI',
          click: () => openOrMoveStageWindow(null, true),
        },
        {
          label: 'Close Stage Output',
          click: () => closeStageWindow(true),
        },
        { type: 'separator' },
        {
          label: 'Auto-Open Stage Output on HDMI Plug-In',
          type: 'checkbox',
          checked: displayConfig.autoOpenStage,
          click: (menuItem) => {
            displayConfig.autoOpenStage = menuItem.checked;
            saveDisplayConfig();
            if (displayConfig.autoOpenStage) {
              userDismissedDisplayId = null;
              scheduleDisplayReconcile(150);
            }
            emitDisplaysChanged();
          },
        },
      ],
    },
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
        { type: 'separator' },
        {
          label: 'Check for Updates…',
          click: () => {
            if (desktopUpdater) {
              void desktopUpdater.checkForUpdates({ silent: false });
            }
          },
        },
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function getSplashIconDataUri() {
  try {
    const iconPath = path.join(__dirname, 'icon.png');
    if (fs.existsSync(iconPath)) {
      return `data:image/png;base64,${fs.readFileSync(iconPath).toString('base64')}`;
    }
  } catch {
    // ignore icon read error
  }
  return '';
}

function buildSplashHtml(titleText, subtitleText, showRetry = false) {
  const esc = (s) =>
    String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const iconUri = getSplashIconDataUri();
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>GLORYFLOW AI</title>
<style>
  html,body{margin:0;height:100%;background:#0B0D11;color:#F5F5F7;font-family:Segoe UI,system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;}
  .card{max-width:460px;padding:32px;text-align:center;background:#12151D;border:1px solid rgba(255,255,255,0.1);border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,0.6);}
  .icon{width:72px;height:72px;border-radius:16px;margin:0 auto 14px;display:block;box-shadow:0 10px 30px rgba(212,168,83,0.22);}
  .brand{font-size:22px;font-weight:700;letter-spacing:0.08em;color:#D4A853;margin-bottom:8px;}
  .title{font-size:15px;font-weight:600;color:#fff;margin-bottom:8px;}
  .sub{font-size:12px;color:#A1A1AA;line-height:1.5;word-break:break-word;}
  .spinner{width:28px;height:28px;border:3px solid rgba(212,168,83,0.2);border-top-color:#D4A853;border-radius:50%;margin:18px auto 14px;animation:spin .8s linear infinite;}
  @keyframes spin{to{transform:rotate(360deg)}}
  .btn{margin-top:16px;padding:8px 18px;border:0;border-radius:6px;background:#D4A853;color:#0B0D11;font-weight:700;font-size:12px;cursor:pointer;}
</style>
</head>
<body>
  <div class="card">
    ${iconUri ? `<img class="icon" src="${iconUri}" alt="GLORYFLOW AI" />` : ''}
    <div class="brand">GLORYFLOW AI</div>
    ${showRetry ? '' : '<div class="spinner"></div>'}
    <div class="title">${esc(titleText)}</div>
    <div class="sub">${esc(subtitleText)}</div>
    ${showRetry ? `<button class="btn" onclick="location.href='http://127.0.0.1:${APP_PORT}/'">Retry Loading App</button>` : ''}
  </div>
</body>
</html>`;
}

function createWindows(userEnv) {
  const primary = screen.getPrimaryDisplay();
  const wa = primary.workArea;
  const width = Math.min(1480, Math.max(960, wa.width - 20));
  const height = Math.min(920, Math.max(640, wa.height - 20));

  mainWindow = new BrowserWindow({
    x: wa.x + Math.max(0, Math.floor((wa.width - width) / 2)),
    y: wa.y + Math.max(0, Math.floor((wa.height - height) / 2)),
    width,
    height,
    backgroundColor: '#0B0D11',
    icon: path.join(__dirname, 'icon.png'),
    title: 'GLORYFLOW AI — Sanctuary Media Director',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      backgroundThrottling: false,
      preload: path.join(__dirname, 'preload.cjs'),
    },
  });

  // Open external API key & open-source download links in the user's system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (
      url.startsWith(`http://127.0.0.1:${APP_PORT}`) ||
      url.startsWith(`http://localhost:${APP_PORT}`)
    ) {
      if (url.includes('output=stage')) {
        openOrMoveStageWindow(null, true);
        return { action: 'deny' };
      }
      return { action: 'allow' };
    }
    if (url.startsWith('https://') || url.startsWith('http://')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  // Show an immediate branded loading splash so the user NEVER stares at a blank black window
  void mainWindow.loadURL(
    `data:text/html;charset=utf-8,${encodeURIComponent(
      buildSplashHtml(
        'Starting Sanctuary Media Director…',
        'Preparing offline Bibles, hymnals, and local broadcast engine.'
      )
    )}`
  );

  let loadRetries = 0;
  let sidecarScheduled = false;
  const appUrl = `http://127.0.0.1:${APP_PORT}/`;

  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    if (!mainWindow || mainWindow.isDestroyed() || isQuitting) return;
    if (validatedURL && validatedURL.startsWith('data:')) return;
    if (errorCode === -3) return; // ERR_ABORTED during normal navigation
    appendStartupLog(`Main window load failed (${errorCode}: ${errorDescription}) attempt=${loadRetries + 1}`);
    if (loadRetries < 15 && !serverExitedEarly) {
      loadRetries += 1;
      setTimeout(() => {
        if (mainWindow && !mainWindow.isDestroyed() && !isQuitting) {
          void mainWindow.loadURL(appUrl);
        }
      }, 400);
    } else {
      void mainWindow.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(
          buildSplashHtml(
            'Local Server Could Not Load',
            `${errorDescription || 'Connection failed'} ${serverStderrTail.trim().slice(-240)}`,
            true
          )
        )}`
      );
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const currentUrl = mainWindow.webContents.getURL();
    if (!currentUrl.startsWith(`http://127.0.0.1:${APP_PORT}`)) return;
    loadRetries = 0;

    // Auto-open Stage Output on external HDMI display AFTER main app is live
    if (displayConfig.autoOpenStage && !stageWindow) {
      openOrMoveStageWindow(null, false);
    }

    // Lightweight cloud-first mode: do NOT auto-spawn heavy local Whisper sidecars.
    // Built-in Windows OS Speech & browser speech remain dormant until offline emergency mode is activated.
    sidecarScheduled = true;
  });

  attachDisplayWatchers();

  mainWindow.on('closed', () => {
    stopWindowsOsSpeech();
    if (stageWindow && !stageWindow.isDestroyed()) stageWindow.destroy();
    app.quit();
  });

  void waitForBackendReady(APP_PORT, 45000).then((res) => {
    if (!mainWindow || mainWindow.isDestroyed() || isQuitting) return;
    if (res.ok) {
      void mainWindow.loadURL(appUrl);
    } else {
      appendStartupLog(`Backend failed readiness check: ${res.reason}`);
      void mainWindow.loadURL(
        `data:text/html;charset=utf-8,${encodeURIComponent(
          buildSplashHtml(
            'Could Not Start Local Engine',
            res.reason || 'Please close and reopen GLORYFLOW AI, or check startup.log in AppData.',
            true
          )
        )}`
      );
    }
  });
}

// Constant, self-contained PowerShell script using built-in Windows .NET System.Speech.
// Zero user input is ever interpolated into this script.
const WINDOWS_OS_SPEECH_PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Speech',
  'try {',
  '  $installed = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()',
  '  if (-not $installed -or $installed.Count -eq 0) {',
  "    [Console]::Out.WriteLine((@{ type = 'error'; message = 'No Windows Speech language pack is installed. Enable Speech in Windows Settings > Time & language > Speech, or switch to Offline Whisper.' } | ConvertTo-Json -Compress))",
  '    [Console]::Out.Flush()',
  '    exit 1',
  '  }',
  "  $chosen = $installed | Where-Object { $_.Culture.Name -eq 'en-US' } | Select-Object -First 1",
  "  if (-not $chosen) { $chosen = $installed | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq 'en' } | Select-Object -First 1 }",
  '  if (-not $chosen) { $chosen = $installed[0] }',
  '  $engine = New-Object System.Speech.Recognition.SpeechRecognitionEngine($chosen)',
  '  $grammar = New-Object System.Speech.Recognition.DictationGrammar',
  "  $grammar.Name = 'Dictation'",
  '  $engine.LoadGrammar($grammar)',
  '  $engine.InitialSilenceTimeout = [TimeSpan]::Zero',
  '  $engine.BabbleTimeout = [TimeSpan]::Zero',
  '  $engine.EndSilenceTimeout = [TimeSpan]::FromMilliseconds(450)',
  '  $engine.EndSilenceTimeoutAmbiguous = [TimeSpan]::FromMilliseconds(650)',
  '  $engine.SetInputToDefaultAudioDevice()',
  '  $null = Register-ObjectEvent -InputObject $engine -EventName SpeechHypothesized -Action {',
  '    $txt = $EventArgs.Result.Text',
  '    if ($txt) {',
  "      [Console]::Out.WriteLine((@{ type = 'interim'; text = $txt } | ConvertTo-Json -Compress))",
  '      [Console]::Out.Flush()',
  '    }',
  '  }',
  '  $null = Register-ObjectEvent -InputObject $engine -EventName SpeechRecognized -Action {',
  '    $txt = $EventArgs.Result.Text',
  '    if ($txt) {',
  "      [Console]::Out.WriteLine((@{ type = 'final'; text = $txt } | ConvertTo-Json -Compress))",
  '      [Console]::Out.Flush()',
  '    }',
  '  }',
  '  $engine.RecognizeAsync([System.Speech.Recognition.RecognizeMode]::Multiple)',
  "  [Console]::Out.WriteLine((@{ type = 'connected'; recognizer = $chosen.Culture.Name } | ConvertTo-Json -Compress))",
  '  [Console]::Out.Flush()',
  '  while ($true) { Start-Sleep -Milliseconds 250 }',
  '} catch {',
  '  $msg = $_.Exception.Message',
  "  if (-not $msg) { $msg = 'Windows OS Speech could not start on the default microphone.' }",
  "  [Console]::Out.WriteLine((@{ type = 'error'; message = $msg } | ConvertTo-Json -Compress))",
  '  [Console]::Out.Flush()',
  '  exit 1',
  '}',
].join('\n');

function emitOsSpeechEvent(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('gloryflow:os-speech-event', payload);
    } catch {
      // ignore closed renderer
    }
  }
}

function stopWindowsOsSpeech() {
  osSpeechBuffer = '';
  const proc = osSpeechProcess;
  osSpeechProcess = null;
  if (proc) {
    try {
      proc.kill();
    } catch {
      // ignore
    }
  }
}

function startWindowsOsSpeech() {
  stopWindowsOsSpeech();
  if (process.platform !== 'win32') {
    return {
      ok: false,
      error:
        'Built-in OS Speech is available on the Windows desktop app. Choose Offline Whisper or Auto Online Failover.',
    };
  }
  try {
    osSpeechSawError = false;
    osSpeechBuffer = '';
    const encoded = Buffer.from(WINDOWS_OS_SPEECH_PS_SCRIPT, 'utf16le').toString('base64');
    const proc = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', encoded],
      {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      }
    );
    osSpeechProcess = proc;

    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (chunk) => {
      if (osSpeechProcess !== proc) return;
      osSpeechBuffer += chunk;
      if (osSpeechBuffer.length > 65536) {
        osSpeechBuffer = osSpeechBuffer.slice(-8192);
      }
      let idx = osSpeechBuffer.indexOf('\n');
      while (idx !== -1) {
        const line = osSpeechBuffer.slice(0, idx).trim();
        osSpeechBuffer = osSpeechBuffer.slice(idx + 1);
        if (line.startsWith('{') && line.endsWith('}')) {
          try {
            const parsed = JSON.parse(line);
            if (parsed && typeof parsed.type === 'string') {
              if (parsed.type === 'error') osSpeechSawError = true;
              emitOsSpeechEvent(parsed);
            }
          } catch {
            // ignore non-JSON line
          }
        }
        idx = osSpeechBuffer.indexOf('\n');
      }
    });

    let stderrTail = '';
    proc.stderr.setEncoding('utf8');
    proc.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk).slice(-600);
    });

    proc.on('error', (err) => {
      if (osSpeechProcess !== proc) return;
      osSpeechProcess = null;
      osSpeechSawError = true;
      emitOsSpeechEvent({
        type: 'error',
        message: `Could not launch Windows Speech (${err.message}). Switch to Offline Whisper or Auto Online Failover.`,
      });
    });

    proc.on('exit', (code) => {
      if (osSpeechProcess !== proc) return;
      osSpeechProcess = null;
      if (!isQuitting && !osSpeechSawError && code !== 0) {
        const hint = stderrTail.trim() ? ` (${stderrTail.trim().slice(0, 160)})` : '';
        emitOsSpeechEvent({
          type: 'error',
          message: `Windows OS Speech stopped unexpectedly${hint}. Switch to Offline Whisper or Auto Online Failover.`,
        });
      }
    });

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: `Could not start Windows OS Speech: ${err && err.message ? err.message : String(err)}`,
    };
  }
}

function isTrustedLocalOrigin(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'http:' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') &&
      String(parsed.port || '80') === String(APP_PORT)
    );
  } catch {
    return false;
  }
}

function setupMediaPermissions() {
  const allowed = new Set(['media', 'audioCapture', 'microphone', 'mediaKeySystem', 'display-capture']);
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (!allowed.has(permission)) return false;
    const origin = requestingOrigin || (webContents ? webContents.getURL() : '');
    return isTrustedLocalOrigin(origin);
  });
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    if (!allowed.has(permission)) {
      callback(false);
      return;
    }
    const origin = (details && details.requestingUrl) || (webContents ? webContents.getURL() : '');
    callback(isTrustedLocalOrigin(origin));
  });

  if (typeof session.defaultSession.setDisplayMediaRequestHandler === 'function') {
    session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
      try {
        const origin = (request && request.frame && request.frame.url) || '';
        if (origin && !isTrustedLocalOrigin(origin)) {
          callback({});
          return;
        }
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        if (!sources || sources.length === 0) {
          callback({});
          return;
        }
        const pending =
          pendingDesktopAudioSelection && Date.now() - pendingDesktopAudioSelection.selectedAt < 30_000
            ? pendingDesktopAudioSelection
            : null;
        pendingDesktopAudioSelection = null;

        let chosen = pending ? sources.find((s) => s.id === pending.sourceId) : null;
        if (!chosen) {
          chosen = sources.find((s) => s.id.startsWith('screen:')) || sources[0];
        }
        try {
          callback({ video: chosen, audio: 'loopback' });
        } catch {
          callback({ video: chosen });
        }
      } catch {
        callback({});
      }
    });
  }
}

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  try {
    // Keep audio capture, timers, and HDMI stage output awake across 2-3+ hour services
    powerBlockerId = powerSaveBlocker.start('prevent-app-suspension');
  } catch {
    powerBlockerId = null;
  }
  APP_PORT = await findAvailablePort(process.env.PORT || '3000');
  setupMediaPermissions();
  const userDataDir = app.getPath('userData');
  const userEnv = loadOrInitUserEnv(userDataDir);
  loadDisplayConfig();
  desktopUpdater = createDesktopUpdater({
    appRoot: getAppRoot(),
    userDataDir,
    onStateChange: (nextState) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.webContents.send('gloryflow:updater-state', nextState);
        } catch {
          // ignore closed renderer
        }
      }
    },
    onBeforeQuitForInstall: () => {
      isQuitting = true;
      stopWindowsOsSpeech();
      try {
        serverProcess?.kill();
      } catch {
        // ignore
      }
      try {
        whisperProcess?.kill();
      } catch {
        // ignore
      }
      app.quit();
    },
  });
  setupMenuAndIpc();
  startBackendServer(userDataDir, userEnv);
  createWindows(userEnv);

  // Silently check GitHub Releases for newer builds shortly after launch (gracefully skips when offline)
  updateCheckTimer = setTimeout(() => {
    updateCheckTimer = null;
    if (!isQuitting && desktopUpdater) {
      void desktopUpdater.checkForUpdates({ silent: true });
    }
  }, 8000);
});

app.on('will-quit', () => {
  isQuitting = true;
  if (reconcileTimer) clearTimeout(reconcileTimer);
  if (updateCheckTimer) clearTimeout(updateCheckTimer);
  if (whisperRestartTimer) clearTimeout(whisperRestartTimer);
  if (whisperDeferredTimer) clearTimeout(whisperDeferredTimer);
  if (powerBlockerId !== null && powerSaveBlocker.isStarted(powerBlockerId)) {
    try {
      powerSaveBlocker.stop(powerBlockerId);
    } catch {
      // ignore
    }
  }
  stopWindowsOsSpeech();
  serverProcess?.kill();
  whisperProcess?.kill();
});
