const { contextBridge, ipcRenderer, webUtils } = require('electron');
const on = (ch) => (cb) => ipcRenderer.on(ch, (_e, d) => cb(d));
contextBridge.exposeInMainWorld('tr', {
  pathFor: (file) => { try { return webUtils.getPathForFile(file); } catch { return ''; } },
  liveStart: () => ipcRenderer.send('tr:live-start'),
  liveStop: () => ipcRenderer.send('tr:live-stop'),
  pickFile: () => ipcRenderer.send('tr:pick-file'),
  dropFile: (p) => ipcRenderer.send('tr:drop-file', p),
  clear: () => ipcRenderer.send('tr:clear'),
  summarize: (text) => ipcRenderer.send('tr:summarize', text || ''),
  copy: (text) => ipcRenderer.send('tr:copy', text),
  close: () => ipcRenderer.send('tr:close'),
  onStatus: on('tr:status'),
  onLivePartial: on('tr:live-partial'),
  onLiveSeg: on('tr:live-seg'),
  onFileSeg: on('tr:file-seg'),
  onFileDone: on('tr:file-done'),
  onSummary: on('tr:summary')
});
