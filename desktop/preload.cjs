const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('gloryflowDesktop', {
  isDesktop: true,
  openEnvFile: () => ipcRenderer.invoke('gloryflow:open-env-file'),
  openEnvFolder: () => ipcRenderer.invoke('gloryflow:open-env-folder'),
});
