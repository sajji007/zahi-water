const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('zahiNative', {
  isDesktop: true,
  loadAll: () => ipcRenderer.sendSync('zstore:loadAll'),
  set: (key, value) => ipcRenderer.send('zstore:set', String(key), String(value)),
  remove: (key) => ipcRenderer.send('zstore:remove', String(key)),
  clear: () => ipcRenderer.send('zstore:clear'),
  saveBackup: (name, bytes) => ipcRenderer.invoke('zbackup:save', String(name), bytes),
  saveBackupAs: (name, bytes) => ipcRenderer.invoke('zbackup:saveAs', String(name), bytes),
  backupInfo: () => ipcRenderer.invoke('zbackup:info'),
  openBackupFolder: () => ipcRenderer.invoke('zbackup:openFolder'),
  chooseBackupFolder: () => ipcRenderer.invoke('zbackup:chooseFolder'),
  onBeforeClose: (callback) => {
    const handler = () => callback();
    ipcRenderer.on('zahi:before-close', handler);
    return () => ipcRenderer.removeListener('zahi:before-close', handler);
  },
  closeNow: () => ipcRenderer.send('zahi:close-now')
});
