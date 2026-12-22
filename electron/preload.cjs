const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('studioDesktop', {
  isDesktop: true,
  getPortableInfo: () => ipcRenderer.invoke('portable:getInfo'),
  openFolder: (target) => ipcRenderer.invoke('portable:openFolder', target),
  readStorage: (key) => ipcRenderer.invoke('storage:read', key),
  writeStorage: (key, data) => ipcRenderer.invoke('storage:write', key, data),
  pickMediaFiles: (options) => ipcRenderer.invoke('media:pickFiles', options),
  saveRecording: (payload) => ipcRenderer.invoke('media:saveRecording', payload),
  saveGeneratedFile: (payload) => ipcRenderer.invoke('media:saveGeneratedFile', payload),
  listOllamaModels: (baseUrl) => ipcRenderer.invoke('ai:listOllamaModels', baseUrl),
  generateAI: (req) => ipcRenderer.invoke('ai:generate', req),
  pickExportPath: (defaultFileName) => ipcRenderer.invoke('export:pickSavePath', defaultFileName),
  renderMp4: (job) => ipcRenderer.invoke('export:renderMp4', job),
  onExportProgress: (callback) => {
    const handler = (_event, pct) => callback(pct);
    ipcRenderer.on('export:progress', handler);
    return () => ipcRenderer.removeListener('export:progress', handler);
  },
});
