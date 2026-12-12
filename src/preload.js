const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orealis', {
  mapInfo: () => ipcRenderer.invoke('map:info'),
  mapVectors: () => ipcRenderer.invoke('map:vectors'),
  initialPolitical: () => ipcRenderer.invoke('map:initial-political'),
  version: () => ipcRenderer.invoke('app:version'),
  onUpdate: (fn) => ipcRenderer.on('update', (_e, d) => fn(d)),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  checkUpdate: () => ipcRenderer.invoke('update:check')
});
