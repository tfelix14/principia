const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('principiaAPI', {
  isElectron: true,
  minimize: () => ipcRenderer.send('window:minimize'),
  toggleMaximize: () => ipcRenderer.send('window:toggle-maximize'),
  close: () => ipcRenderer.send('window:close'),
  isMaximized: () => ipcRenderer.invoke('window:is-maximized'),
  onMaximizedChange: (callback) => {
    const handler = (_event, isMax) => callback(Boolean(isMax));
    ipcRenderer.on('window:maximized-changed', handler);
    return () => ipcRenderer.removeListener('window:maximized-changed', handler);
  },
  readFile: (filePath) => ipcRenderer.invoke('file:read', filePath),
  readImageDataUrl: (filePath) => ipcRenderer.invoke('file:read-image', filePath),
  scanBooks: (dirs) => ipcRenderer.invoke('books:scan', dirs),
  loadState: (customRoot) => ipcRenderer.invoke('state:load', customRoot),
  saveState: (state) => ipcRenderer.invoke('state:save', state),
  runAgy: (payload) => ipcRenderer.invoke('agy:run', payload),
  getAgyUsage: () => ipcRenderer.invoke('agy:usage'),
  savePaper: (payload) => ipcRenderer.invoke('paper:save', payload),
  pickFolder: (defaultPath) => ipcRenderer.invoke('folder:pick', defaultPath),
  pickPdfFile: (defaultPath) => ipcRenderer.invoke('file:pick-pdf', defaultPath),
  openInOS: (targetPath) => ipcRenderer.invoke('folder:open-in-os', targetPath),
});
