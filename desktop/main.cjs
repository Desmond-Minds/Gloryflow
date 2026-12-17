const { app, BrowserWindow, Menu, ipcMain, screen, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

let mainWindow = null;
let stageWindow = null;
let serverProcess = null;
let whisperProcess = null;
let activeStageDisplayId = null;
let userDismissedDisplayId = null;
let reconcileTimer = null;
let displayConfig = { autoOpenStage: true, preferredDisplayId: null };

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
    GLORYFLOW_WHISPER_LANG:
      userEnv.GLORYFLOW_WHISPER_LANG || process.env.GLORYFLOW_WHISPER_LANG || 'en',
  };

  if (fs.existsSync(compiledSidecar)) {
    whisperProcess = spawn(compiledSidecar, [], {
      cwd: getAppRoot(),
      windowsHide: true,
      env,
      stdio: 'pipe',
    });
  } else {
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';
    whisperProcess = spawn(pythonCmd, [sidecarScript], {
      cwd: getAppRoot(),
      windowsHide: true,
      env,
      stdio: 'pipe',
    });
  }

  whisperProcess.stdout?.on('data', (d) => process.stdout.write(d));
  whisperProcess.stderr?.on('data', (d) => process.stderr.write(d));
  whisperProcess.on('error', (err) => {
    console.warn('[Desktop] Offline Whisper sidecar could not start:', err.message);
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
      ],
    },
    { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindows() {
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
    title: 'GLORYFLOW AI — Sanctuary Media Director',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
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

  mainWindow.loadURL(`http://127.0.0.1:${APP_PORT}/`);

  // EasyWorship-style: auto-open Stage Output fullscreen on any connected external/HDMI display
  if (displayConfig.autoOpenStage) {
    openOrMoveStageWindow(null, false);
  }

  attachDisplayWatchers();

  mainWindow.on('closed', () => {
    if (stageWindow && !stageWindow.isDestroyed()) stageWindow.destroy();
    app.quit();
  });
}

app.whenReady().then(() => {
  const userDataDir = app.getPath('userData');
  const userEnv = loadOrInitUserEnv(userDataDir);
  loadDisplayConfig();
  setupMenuAndIpc();
  startBackendServer(userDataDir, userEnv);
  startOfflineWhisperSidecar(userEnv);
  setTimeout(createWindows, 1800);
});

app.on('will-quit', () => {
  if (reconcileTimer) clearTimeout(reconcileTimer);
  serverProcess?.kill();
  whisperProcess?.kill();
});
