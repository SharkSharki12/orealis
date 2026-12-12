const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('orealis', {
  mapInfo: () => ipcRenderer.invoke('map:info'),
  discord: {
    setToken: (t) => ipcRenderer.invoke('discord:token:set', t),
    hasToken: () => ipcRenderer.invoke('discord:token:has'),
    getToken: () => ipcRenderer.invoke('discord:token:get'),
    rest: (method, route, payload, files) => ipcRenderer.invoke('discord:rest', method, route, payload, files),
    webhook: (url, payload, files) => ipcRenderer.invoke('discord:webhook', url, payload, files)
  },
  mapVectors: () => ipcRenderer.invoke('map:vectors'),
  initialPolitical: () => ipcRenderer.invoke('map:initial-political'),
  version: () => ipcRenderer.invoke('app:version'),
  onUpdate: (fn) => ipcRenderer.on('update', (_e, d) => fn(d)),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  checkUpdate: () => ipcRenderer.invoke('update:check')
});
