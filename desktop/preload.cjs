const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('gloryflowDesktop', {
  isDesktop: true,
  openEnvFile: () => ipcRenderer.invoke('gloryflow:open-env-file'),
  openEnvFolder: () => ipcRenderer.invoke('gloryflow:open-env-folder'),
  getDisplays: () => ipcRenderer.invoke('gloryflow:get-displays'),
  openStageWindow: (displayId = null, allowPrimaryFallback = false) =>
    ipcRenderer.invoke('gloryflow:open-stage-window', { displayId, allowPrimaryFallback }),
  closeStageWindow: () => ipcRenderer.invoke('gloryflow:close-stage-window'),
  setDisplayConfig: (patch) => ipcRenderer.invoke('gloryflow:set-display-config', patch || {}),
  onDisplaysChanged: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, snapshot) => callback(snapshot);
    ipcRenderer.on('gloryflow:displays-changed', listener);
    return () => ipcRenderer.removeListener('gloryflow:displays-changed', listener);
  },
  getPathForFile: (file) => {
    try {
      if (webUtils && typeof webUtils.getPathForFile === 'function' && file) {
        return webUtils.getPathForFile(file) || '';
      }
      return (file && typeof file.path === 'string' && file.path) || '';
    } catch {
      return '';
    }
  },
  getLocalAiConfig: () => ipcRenderer.invoke('gloryflow:get-local-ai-config'),
  selectLocalAiPath: (tool, mode = 'file') =>
    ipcRenderer.invoke('gloryflow:select-local-ai-path', { tool, mode }),
  importLocalAiPath: (tool, filePath) =>
    ipcRenderer.invoke('gloryflow:import-local-ai-path', { tool, filePath }),
  launchLocalAi: (tool) => ipcRenderer.invoke('gloryflow:launch-local-ai', { tool }),
  openLocalAiFolder: (tool) => ipcRenderer.invoke('gloryflow:open-local-ai-folder', { tool }),
  saveLocalAiConfig: (patch) => ipcRenderer.invoke('gloryflow:save-local-ai-config', patch || {}),
  removeLocalAiModel: (tool, filePath) =>
    ipcRenderer.invoke('gloryflow:remove-local-ai-model', { tool, filePath }),
  selectOfflineModelPath: (mode = 'file') =>
    ipcRenderer.invoke('gloryflow:select-offline-model-path', { mode }),
  importOfflineModelPath: (modelId, filePaths) =>
    ipcRenderer.invoke('gloryflow:import-offline-model-path', { modelId, filePaths }),
  openOfflineModelsFolder: (modelId) =>
    ipcRenderer.invoke('gloryflow:open-offline-models-folder', { modelId }),
  restartWhisperSidecar: (preferredModelId) =>
    ipcRenderer.invoke('gloryflow:restart-whisper-sidecar', preferredModelId || ''),
  startOsSpeech: () => ipcRenderer.invoke('gloryflow:os-speech-start'),
  stopOsSpeech: () => ipcRenderer.invoke('gloryflow:os-speech-stop'),
  onOsSpeechEvent: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('gloryflow:os-speech-event', listener);
    return () => ipcRenderer.removeListener('gloryflow:os-speech-event', listener);
  },
  getDesktopAudioSources: () => ipcRenderer.invoke('gloryflow:get-desktop-audio-sources'),
  selectDesktopAudioSource: (payload) =>
    ipcRenderer.invoke('gloryflow:select-desktop-audio-source', payload || {}),
  getUpdateState: () => ipcRenderer.invoke('gloryflow:updater-get-state'),
  checkForUpdates: (opts) => ipcRenderer.invoke('gloryflow:updater-check', opts || {}),
  installUpdate: () => ipcRenderer.invoke('gloryflow:updater-install'),
  saveUpdaterConfig: (patch) => ipcRenderer.invoke('gloryflow:updater-save-config', patch || {}),
  onUpdateState: (callback) => {
    if (typeof callback !== 'function') return () => {};
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('gloryflow:updater-state', listener);
    return () => ipcRenderer.removeListener('gloryflow:updater-state', listener);
  },
});
