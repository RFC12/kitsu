const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('kitsuGroup', {
  onData: (cb) => ipcRenderer.on('group:data', (_e, d) => cb(d)),
  openItem: (p) => ipcRenderer.send('group:open-item', p),
  collapse: (id, collapsed) => ipcRenderer.send('group:collapse', { id, collapsed }),
  close: (id) => ipcRenderer.send('group:close', id),
  remove: (id) => ipcRenderer.send('group:remove', id),
  addApp: (id) => ipcRenderer.send('group:add-app', id),
  moveItem: (fromId, itemId, category) => ipcRenderer.send('group:move-item', { fromId, itemId, category }),
  rename: (id, name) => ipcRenderer.send('group:rename', { id, name })
});
