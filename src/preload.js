const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (cb) => {
  const fn = (_e, data) => cb(data);
  ipcRenderer.on(channel, fn);
  return () => ipcRenderer.removeListener(channel, fn);
};

contextBridge.exposeInMainWorld('kitsu', {
  // zorro
  dragStart: () => ipcRenderer.send('fox:drag-start'),
  dragEnd: () => ipcRenderer.send('fox:drag-end'),
  click: () => ipcRenderer.send('fox:click'),
  pet: () => ipcRenderer.send('fox:pet'),
  menu: () => ipcRenderer.send('fox:menu'),
  setIgnore: (v) => ipcRenderer.send('fox:ignore', v),
  setMood: (m) => ipcRenderer.send('fox:mood', m),
  say: (t) => ipcRenderer.send('fox:say', t),
  dblclick: () => ipcRenderer.send('fox:dblclick'),
  play: (v) => ipcRenderer.send('fox:play', v),
  onState: on('fox:state'),
  onSay: on('fox:say'),
  onBounce: on('fox:bounce'),
  onTilt: on('fox:tilt'),
  onLand: on('fox:land'),
  onTrick: on('fox:trick'),
  onWork: on('fox:work'),
  onActivity: on('fox:activity'),
  onIdleAnim: on('fox:idle-anim'),
  onMusic: on('fox:music'),
  onMusicLevel: on('fox:music-level'),
  onAskPassword: on('fox:ask-password'),
  password: (d) => ipcRenderer.send('fox:password', d),

  // ventana (chat) de Kitsu
  hide: () => ipcRenderer.send('bar:hide'),
  expand: () => ipcRenderer.send('bar:expand'),
  settings: (open) => ipcRenderer.send('bar:settings', open),
  input: (text) => ipcRenderer.invoke('bar:input', text),
  onBusy: on('bar:busy'),
  onSpeak: on('bar:speak'),
  onPlayWav: on('bar:play-wav'),
  onStopSpeech: on('bar:stop-speech'),
  onAnswer: on('bar:answer'),
  onUserMsg: on('bar:user-msg'),
  onOpenChat: on('bar:open-chat'),
  onNewChat: on('bar:new-chat'),
  onNote: on('bar:note'),
  onExpanded: on('bar:expanded'),
  onSettings: on('bar:settings'),

  // ajustes
  getConfig: () => ipcRenderer.invoke('config:get'),
  setConfig: (p) => ipcRenderer.invoke('config:set', p),
  onConfig: on('config:changed'),
  openExternal: (u) => ipcRenderer.send('open:external', u),
  openExtensionFolder: () => ipcRenderer.send('open:extension-folder'),

  // v4
  getTasks: () => ipcRenderer.invoke('tasks:get'),
  saveTasks: (list) => ipcRenderer.invoke('tasks:save', list),
  runMaint: (which) => ipcRenderer.send('maint:run', which),
  pickWatchDir: () => ipcRenderer.invoke('watch:pick'),
  undoOrganize: () => ipcRenderer.send('watch:undo'),
  organizeNow: () => ipcRenderer.send('watch:now'),
  dropFiles: (paths) => ipcRenderer.send('files:dropped', paths),
  testGemini: () => ipcRenderer.invoke('gemini:test'),
  listGemini: () => ipcRenderer.invoke('gemini:models'),
  resetBrain: () => ipcRenderer.send('brain:reset'),
  piperInfo: () => ipcRenderer.invoke('piper:info'),
  openPiperFolder: () => ipcRenderer.send('piper:folder'),
  pickPiperVoice: () => ipcRenderer.invoke('piper:pick')
});

// Arrastrar y soltar archivos sobre el zorro (obtiene la ruta real del archivo)
try {
  const { webUtils } = require('electron');
  window.addEventListener('dragover', (e) => { e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    e.preventDefault();
    const paths = [];
    for (const f of e.dataTransfer.files) {
      try { paths.push(webUtils.getPathForFile(f)); } catch {}
    }
    if (paths.length) ipcRenderer.send('files:dropped', paths);
  });
} catch {}
