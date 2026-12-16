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

function startBackendServer() {
  const rootDir = getAppRoot();
  const bundledServer = path.join(rootDir, 'dist-server', 'server.mjs');
  if (fs.existsSync(bundledServer)) {
    // Runs inside Electron's built-in Node runtime — no external Node.js install required on the church PC
    serverProcess = spawn(process.execPath, [bundledServer], {
      cwd: rootDir,
      windowsHide: true,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: '1',
        PORT: APP_PORT,
        NODE_ENV: 'production',
        GLORYFLOW_DATA_DIR: app.getPath('userData'),
      },
      stdio: 'pipe',
    });
  } else {
    serverProcess = spawn('node', ['server.ts'], {
      cwd: rootDir,
      windowsHide: true,
      env: { ...process.env, PORT: APP_PORT, NODE_ENV: 'production' },
      stdio: 'pipe',
    });
  }
  serverProcess.stdout?.on('data', (d) => process.stdout.write(d));
  serverProcess.stderr?.on('data', (d) => process.stderr.write(d));
}

function startOfflineWhisperSidecar() {
  const resBase = getResourcesBase();
  const modelDir = path.join(resBase, 'desktop', 'models', 'faster-whisper-medium');
  const compiledSidecar = path.join(resBase, 'desktop', 'sidecar-bin', 'whisper-sidecar.exe');
  const sidecarScript = path.join(__dirname, 'whisper-sidecar.py');

  const env = {
    ...process.env,
    GLORYFLOW_WHISPER_MODEL_DIR: fs.existsSync(modelDir) ? modelDir : 'medium.en',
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
