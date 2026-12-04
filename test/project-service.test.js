// Prueba del servicio completo del modo Proyecto (sin Electron) contra el Ollama falso.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mock = require('./mock-ollama');

const TEMPLATE = path.join(__dirname, '..', 'src', 'features', 'project', 'bench-template');
function copyDir(a, b) { fs.mkdirSync(b, { recursive: true }); for (const e of fs.readdirSync(a, { withFileTypes: true })) { const s = path.join(a, e.name), d = path.join(b, e.name); if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d); } }
const waitFor = (events, type, ms = 20000) => new Promise((res, rej) => { const t0 = Date.now(); const iv = setInterval(() => { const e = events.find((x) => x.type === type); if (e) { clearInterval(iv); res(e); } else if (Date.now() - t0 > ms) { clearInterval(iv); rej(new Error('timeout ' + type)); } }, 50); });

let srv, svc, events, config;
test.before(async () => {
  srv = await mock.start(0);
  process.env.KITSU_OLLAMA_URL = 'http://127.0.0.1:' + srv.port;
  for (const k of Object.keys(require.cache)) if (k.includes('features/project')) delete require.cache[k];
  events = []; config = { projModel: 'mock-coder:7b' };
  const createProject = require('../src/features/project');
  svc = createProject({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-data-')), send: (e) => events.push(e), getConfig: () => config, setConfig: (p) => Object.assign(config, p), isGaming: () => false, ensureOllama: async () => true, notify: () => {} });
});
test.after(() => { svc.dispose(); srv.server.close(); });

test('proyecto + agente: tarea completa con informe', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-proj-')); copyDir(TEMPLATE, dir);
  const p = await svc.call('createProject', { folder: dir });
  const { threadId } = await svc.call('send', { projectId: p.id, text: 'Encuentra por qué falla esta prueba, corrige el problema y enséñame cómo verificaste el arreglo', mode: 'agent' });
  const end = await waitFor(events, 'run-end');
  const rep = end.message.report;
  assert.strictEqual(rep.status, 'ok');
  assert.strictEqual(rep.lastCommand.exitCode, 0);
  assert.strictEqual(end.message.model, 'mock-coder:7b');
  assert.match(rep.diff, /percent \/ 100/);
  const t = await svc.call('thread', { id: p.id, threadId });
  assert.strictEqual(t.messages.length, 2);
  assert.ok(events.some((e) => e.type === 'plan' && e.location.includes('127.0.0.1')));
});

test('chat de trabajo usa los archivos del proyecto', async () => {
  events.length = 0;
  const p = await svc.call('createProject', { name: 'Ideas' });
  const f = path.join(os.tmpdir(), 'presupuesto.md'); fs.writeFileSync(f, '# Presupuesto 2027\nEl presupuesto de marketing es de 500 zorros.');
  const added = await svc.call('addKnowledge', { id: p.id, paths: [f] });
  assert.strictEqual(added[0].error, '');
  await svc.call('send', { projectId: p.id, text: '¿Cuál es el presupuesto?', mode: 'chat' });
  const end = await waitFor(events, 'run-end');
  assert.match(end.message.content, /presupuesto/);
  assert.deepStrictEqual(end.message.stats.sources, ['presupuesto.md']);
  assert.ok(events.filter((e) => e.type === 'delta').length > 3, 'debe llegar en streaming');
});

test('modelos: instalados con capacidades y candidatos con tamaño', async () => {
  const m = await svc.call('models');
  assert.ok(m.up);
  const c = m.installed.find((x) => x.name === 'mock-coder:7b');
  assert.ok(c.tools); assert.strictEqual(c.ctx, 32768);
  assert.ok(m.candidates.find((x) => x.name === 'qwen2.5-coder:7b').size > 4e9);
});

test('banco de pruebas: mide, verifica por su cuenta y recomienda', async () => {
  events.length = 0;
  await svc.call('bench', { names: ['mock-coder:7b', 'mock-json:3b'] });
  const done = await waitFor(events, 'bench-done', 60000);
  const rs = done.data.results;
  assert.strictEqual(rs.length, 2);
  for (const r of rs) { assert.ok(r.solved, JSON.stringify(r)); assert.ok(r.testsUnchanged); assert.strictEqual(r.exitCode, 0); assert.ok(r.tps > 0); }
  assert.ok(['mock-coder:7b', 'mock-json:3b'].includes(done.data.recommended));
  const saved = await svc.call('benchResult');
  assert.strictEqual(saved.recommended, done.data.recommended);
});

test('sin proyecto: "Chat rápido" se crea solo y diseña con vista previa', async () => {
  events.length = 0;
  const d = await svc.call('ensureDefault');
  const d2 = await svc.call('ensureDefault');
  assert.strictEqual(d.id, d2.id);
  await svc.call('send', { projectId: d.id, text: 'Diseña una tarjeta de presentación para Zorro Café', mode: 'auto', model: 'auto' });
  const end = await waitFor(events, 'run-end');
  assert.strictEqual(end.message.route.route, 'design');
  assert.match(end.message.content, /```html/);
});
