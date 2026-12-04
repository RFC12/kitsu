// Prueba de extremo a extremo con tu Ollama REAL y la red externa BLOQUEADA.
// Uso (en Windows, dentro de la carpeta de Kitsu):  node test/e2e-ollama.js qwen2.5:7b
// Copia un proyecto con un fallo, deja que el agente lo encuentre, lo edite y ejecute la prueba,
// y muestra el diff, el comando, su código de salida y el modelo que hizo el trabajo.
'use strict';
const net = require('net');
const dns = require('dns');
const fs = require('fs');
const os = require('os');
const path = require('path');

// ---- 1) Bloqueo de red: solo se permite localhost (Ollama en 127.0.0.1:11434) ----
const blocked = [];
const isLocal = (h) => !h || /^(localhost|127\.\d+\.\d+\.\d+|::1|\[::1\])$/i.test(String(h));
const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = typeof args[0] === 'object' && args[0] !== null ? args[0] : { port: args[0], host: args[1] };
  if (o.path) return origConnect.apply(this, args);   // tuberías locales
  if (!isLocal(o.host || 'localhost')) { blocked.push(`${o.host}:${o.port}`); process.nextTick(() => this.destroy(new Error('Red externa bloqueada por la prueba: ' + o.host))); return this; }
  return origConnect.apply(this, args);
};
const origLookup = dns.lookup;
dns.lookup = function (host, ...rest) { if (!isLocal(host)) { blocked.push('dns:' + host); const cb = rest.pop(); return process.nextTick(() => cb(new Error('DNS bloqueado: ' + host))); } return origLookup.call(this, host, ...rest); };
const origFetch = globalThis.fetch;
globalThis.fetch = (u, ...r) => { const url = new URL(String(u && u.url ? u.url : u)); if (!isLocal(url.hostname)) { blocked.push(url.href); return Promise.reject(new Error('Red externa bloqueada: ' + url.host)); } return origFetch(u, ...r); };

const { createWorkspace } = require('../src/features/project/workspace');
const { runTask } = require('../src/features/project/agent');
const models = require('../src/features/project/models');

const TEMPLATE = path.join(__dirname, '..', 'src', 'features', 'project', 'bench-template');
function copyDir(a, b) { fs.mkdirSync(b, { recursive: true }); for (const e of fs.readdirSync(a, { withFileTypes: true })) { const s = path.join(a, e.name), d = path.join(b, e.name); if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d); } }

(async () => {
  const model = process.argv[2] || 'qwen2.5:7b';
  const line = '─'.repeat(70);
  // Comprobación de que la red externa está cortada de verdad
  let externalOk = true;
  try { await fetch('https://ollama.com', { signal: AbortSignal.timeout(4000) }); } catch (e) { externalOk = false; }
  console.log(line + '\nRED EXTERNA: ' + (externalOk ? 'ABIERTA (¡la prueba no es válida!)' : 'bloqueada ✔ (solo localhost)'));
  if (!(await models.up())) { console.log('Ollama no responde en 127.0.0.1:11434'); process.exit(2); }
  const inst = await models.installed();
  console.log('Modelos instalados: ' + inst.map((m) => `${m.name} (${(m.size / 1024 ** 3).toFixed(1)} GB${m.tools ? ', herramientas' : ''})`).join(', '));
  if (!inst.some((m) => m.name === model)) { console.log('El modelo ' + model + ' no está instalado.'); process.exit(2); }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-e2e-'));
  copyDir(TEMPLATE, dir);
  console.log('Proyecto de prueba: ' + dir);
  const ws = createWorkspace(dir, { confirm: async (q) => { console.log('  [confirmación pedida → NO] ' + q.title + ': ' + q.detail); return false; } });
  const before = await ws.execShell('node --test', 120, { quiet: true });
  console.log('Antes: node --test → código ' + before.exitCode + ' (debe fallar)');
  console.log(line + '\nTAREA: Encuentra por qué falla esta prueba, corrige el problema y enséñame cómo verificaste el arreglo\n' + line);

  const rep = await runTask({
    ws, model, task: 'Encuentra por qué falla esta prueba, corrige el problema y enséñame cómo verificaste el arreglo.', numCtx: 8192, keepAlive: '10m', maxSteps: 30,
    onEvent: (e) => {
      if (e.type === 'tool') console.log(`  → ${e.name} ${JSON.stringify(e.args).slice(0, 110)}`);
      if (e.type === 'tool-result') console.log(`    ${e.ok ? '✓' : '✗'} ${String(e.text).split('\n')[0].slice(0, 100)}${e.exitCode !== undefined && e.exitCode !== null ? ' [salida ' + e.exitCode + ']' : ''}`);
      if (e.type === 'note') console.log('  ℹ ' + e.text);
    }
  });
  const after = await ws.execShell('node --test', 120, { quiet: true });
  console.log(line + '\nMODELO QUE HIZO EL TRABAJO: ' + rep.model + '  ·  cliente: ' + rep.client + '  ·  ' + rep.where);
  console.log('ESTADO: ' + rep.status + '  ·  pasos ' + rep.steps + '  ·  herramientas ' + rep.validCalls + '/' + rep.toolCalls + '  ·  ' + (rep.ms / 1000).toFixed(1) + ' s  ·  ' + rep.tps.toFixed(1) + ' tok/s  ·  modo ' + rep.mode);
  console.log('RESUMEN DEL MODELO: ' + rep.summary);
  console.log('VERIFICACIÓN DEL MODELO: ' + (rep.verification || '(no indicó)'));
  console.log(line + '\nCOMANDOS EJECUTADOS POR EL AGENTE:');
  for (const c of rep.commands) console.log(`  $ ${c.command}  → código de salida ${c.exitCode}`);
  console.log(line + '\nDIFF:\n' + (rep.diff || '(sin cambios)'));
  console.log(line + '\nCOMPROBACIÓN INDEPENDIENTE DE KITSU: node --test → código ' + after.exitCode);
  console.log('Intentos de red externa bloqueados durante la tarea: ' + blocked.filter((b) => !/ollama\.com/.test(b)).length);
  console.log(line);
  process.exit(after.exitCode === 0 ? 0 : 1);
})().catch((e) => { console.error(e); process.exit(3); });
