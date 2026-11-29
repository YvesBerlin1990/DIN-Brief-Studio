const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopBridge', Object.freeze({
  platform: 'windows',
  loadSession: () => ipcRenderer.invoke('studio:load-session'),
  saveSession: value => ipcRenderer.invoke('studio:save-session',value),
  cloudTestConfig: () => ipcRenderer.invoke('studio:cloud-test-config'),
  loadStorage: () => ipcRenderer.invoke('studio:load-storage'),
  saveStorage: value => ipcRenderer.invoke('studio:save-storage', value),
  readAsset: (scope,id) => ipcRenderer.invoke('studio:read-asset', {scope,id}),
  writeAsset: (scope,id,bytes) => ipcRenderer.invoke('studio:write-asset', {scope,id,bytes}),
  pruneAssets: (scope,keep) => ipcRenderer.invoke('studio:prune-assets', {scope,keep}),
  saveFile: (filename, bytes) => ipcRenderer.invoke('studio:save-file', { filename, bytes }),
  openFile: () => ipcRenderer.invoke('studio:open-file'),
  pendingOpenFile: () => ipcRenderer.invoke('studio:pending-open-file'),
  onOpenFile: callback => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('studio:open-file-request', (_event, file) => callback(file));
  },
  updateStatus: () => ipcRenderer.invoke('studio:update-status'),
  onUpdateStatus: callback => {
    if (typeof callback !== 'function') return;
    ipcRenderer.on('studio:update-status', (_event, status) => callback(status));
  },
  previewPdf: bytes => ipcRenderer.invoke('studio:preview-pdf', bytes),
  copyText: text => ipcRenderer.invoke('studio:copy', text),
  openExternal: url => ipcRenderer.invoke('studio:open-external', url),
}));
