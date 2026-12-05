// Puente común para las ventanas de herramientas (Reparar PC, Traductor, Tron).
const { contextBridge, ipcRenderer, webUtils } = require('electron');
const OK = /^(rp|tl|tron|pj|su|ln|st|up):[a-zA-Z-]+$/;
contextBridge.exposeInMainWorld('kitsu', {
  send: (ch, data) => { if (OK.test(ch)) ipcRenderer.send(ch, data); },
  invoke: (ch, data) => (OK.test(ch) ? ipcRenderer.invoke(ch, data) : Promise.reject(new Error('canal no permitido'))),
  on: (ch, cb) => { if (OK.test(ch)) ipcRenderer.on(ch, (_e, d) => cb(d)); },
  pathFor: (file) => { try { return webUtils.getPathForFile(file); } catch (e) { return ''; } }
});
