const { contextBridge, ipcRenderer } = require('electron');
const on = (ch) => (cb) => { const fn = (_e, d) => cb(d); ipcRenderer.on(ch, fn); return () => ipcRenderer.removeListener(ch, fn); };

contextBridge.exposeInMainWorld('kitsuOrg', {
  analyze: () => ipcRenderer.send('org:analyze'),
  preview: () => ipcRenderer.invoke('org:preview'),
  apply: () => ipcRenderer.send('org:apply'),
  undo: () => ipcRenderer.send('org:undo'),
  saveLayout: () => ipcRenderer.send('org:save-layout'),
  setPreset: (p) => ipcRenderer.send('org:preset', p),
  setActive: (v) => ipcRenderer.send('org:set-active', v),
  setHideNative: (v) => ipcRenderer.send('org:set-hidenative', v),
  setLocked: (v) => ipcRenderer.send('org:set-locked', v),
  setEmbed: (v) => ipcRenderer.send('org:set-embed', v),
  setAutoApps: (v) => ipcRenderer.send('org:set-autoapps', v),
  resetKitsu: () => ipcRenderer.send('org:reset-kitsu'),
  restoreNative: () => ipcRenderer.send('org:restore-native'),
  close: () => ipcRenderer.send('org:close'),
  onState: on('org:state'),
  onApplied: on('org:applied'),
  onUndone: on('org:undone')
});
