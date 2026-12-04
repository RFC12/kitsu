// Prueba real del modo ✨ Auto con tu Ollama: decide la ruta y el modelo y responde.
// Uso: node test/e2e-auto.js "pregunta" [archivo adjunto] [carpeta del proyecto]
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const createProject = require('../src/features/project');

(async () => {
  const [text = '¿de qué trata este documento?', file = '', folder = ''] = process.argv.slice(2);
  const events = [];
  const svc = createProject({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-auto-')), send: (e) => events.push(e), getConfig: () => ({}), setConfig: () => {}, isGaming: () => false, ensureOllama: async () => true, notify: () => {},
    pythonExe: () => path.join(os.homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe') });
  const p = await svc.call('createProject', folder ? { folder } : { name: 'Prueba auto' });
  const t0 = Date.now();
  await svc.call('send', { projectId: p.id, text, mode: 'auto', model: 'auto', attachments: file ? [file] : [] });
  while (!events.some((e) => e.type === 'run-end')) await new Promise((r) => setTimeout(r, 200));
  const route = events.find((e) => e.type === 'route');
  const plan = events.find((e) => e.type === 'plan');
  const end = events.find((e) => e.type === 'run-end').message;
  console.log('RUTA: ' + route.label + '  (' + route.why + ')' + (route.web ? ' + web' : ''));
  console.log('MODELO: ' + route.model + '  (' + route.modelWhy + ')  · contexto ' + (plan && plan.numCtx) + ' · ' + (plan && plan.fit));
  if (end.stats) console.log('FUENTES: ' + (end.stats.sources || []).join(', ') + ' · ' + (end.stats.tps || 0).toFixed(1) + ' tok/s');
  console.log('TIEMPO: ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s\n──────────────\n' + String(end.content).slice(0, 2500));
  svc.dispose(); process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
