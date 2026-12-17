const { contextBridge, ipcRenderer } = require('electron');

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
});
