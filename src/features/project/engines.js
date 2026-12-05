// Motores de agente de programación, intercambiables y 100 % locales con Ollama:
//   kitsu    → el agente propio de Kitsu (siempre disponible)
//   opencode → OpenCode (opencode.ai), agente de terminal de código abierto, similar a Claude Code
//   aider    → Aider (aider.chat), programación en pareja por terminal, muy maduro con Git
//   cline    → Cline, extensión de VS Code que convierte el editor en un agente autónomo
// Cada motor sabe: detectarse, instalarse, configurarse para Ollama, ejecutar una tarea y abrirse en modo interactivo.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { refreshPath } = require('../envpath');

const IS_WIN = process.platform === 'win32';
const OLLAMA = process.env.KITSU_OLLAMA_URL || 'http://127.0.0.1:11434';
// Los .cmd/.bat necesitan cmd.exe: se lanzan como UNA línea con cada parte entre comillas (rutas con espacios, sin avisos de Node)
const qa = (a) => '"' + String(a).replace(/"/g, "'").replace(/[\r\n]+/g, ' ') + '"';
const isCmd = (f) => IS_WIN && /\.(cmd|bat)$/i.test(f);
// cmd.exe /s /c "<línea>": con /s quita solo las comillas externas y respeta las de cada argumento
const cmdArgs = (file, args) => ['/d', '/s', '/c', '"' + [file, ...args].map(qa).join(' ') + '"'];
const VERB = { windowsVerbatimArguments: true };
const run = (file, args, ms = 15000, opts = {}) => new Promise((res) => {
  let tries = 0;
  const cb = (err, out, errOut) => {
    if (err && err.code === 'EBUSY' && tries++ < 8) return setTimeout(go, 900);
    res({ ok: !err, out: String(out || '') + String(errOut || ''), code: err ? (typeof err.code === 'number' ? err.code : 1) : 0 });
  };
  const o = { windowsHide: true, timeout: ms, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8', ...opts };
  const go = () => (isCmd(file) ? execFile('cmd.exe', cmdArgs(file, args), { ...o, ...VERB }, cb) : execFile(file, args, o, cb));
  go();
});
async function which(cmd) {
  refreshPath();
  const r = await run(IS_WIN ? 'where' : 'which', [cmd], 6000);
  if (!r.ok) return '';
  const lines = r.out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  return (IS_WIN ? lines.find((l) => /\.(exe|cmd|bat)$/i.test(l)) : lines[0]) || '';
}
const home = (...p) => path.join(os.homedir(), ...p);
// Lugares típicos donde quedan los ejecutables aunque el PATH de Kitsu aún no se haya refrescado
const EXTRA = {
  aider: [home('.local', 'bin', 'aider.exe'), home('.local', 'bin', 'aider')],
  code: [home('AppData', 'Local', 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'), 'C:\\Program Files\\Microsoft VS Code\\bin\\code.cmd'],
  opencode: [home('AppData', 'Roaming', 'npm', 'opencode.cmd')]
};
async function find(cmd) { const w = await which(cmd); if (w) return w; return (EXTRA[cmd] || []).find((f) => fs.existsSync(f)) || ''; }

const CLINE_ID = 'saoudrizwan.claude-dev';

const ENGINES = {
  kitsu: { id: 'kitsu', name: 'Kitsu Agente', icon: '🦊', kind: 'Integrado', desc: 'El agente propio de Kitsu: busca, lee, edita y ejecuta en tu carpeta con permisos, diff y verificación. Funciona con cualquier modelo.', site: '' },
  opencode: { id: 'opencode', name: 'OpenCode', icon: '⌬', kind: 'Terminal', desc: 'Agente de código abierto, gratuito y parecido a Claude Code: navega el proyecto, edita archivos y ejecuta comandos solo.', site: 'https://opencode.ai/', size: 0.15 },
  aider: { id: 'aider', name: 'Aider', icon: '🤝', kind: 'Terminal', desc: 'Programación en pareja muy madura: edita varios archivos a la vez con un mapa del repositorio y se integra con Git.', site: 'https://aider.chat/', size: 0.4 },
  cline: { id: 'cline', name: 'Cline (VS Code)', icon: '🧩', kind: 'Editor', desc: 'Convierte VS Code en un agente autónomo: crea archivos, instala dependencias, abre el navegador para probar tu web y corrige sus errores.', site: 'https://cline.bot/', size: 0.45 }
};

/** Estado de todos los motores. */
async function detect() {
  const [opencode, aider, code, node, python] = await Promise.all([find('opencode'), find('aider'), find('code'), find('node'), find('python')]);
  let clineOk = false;
  if (code) { const r = await run(code, ['--list-extensions'], 20000); clineOk = new RegExp(CLINE_ID.replace('.', '\\.'), 'i').test(r.out); }
  const out = {
    kitsu: { ...ENGINES.kitsu, installed: true, exe: '', ready: true },
    opencode: { ...ENGINES.opencode, installed: !!opencode, exe: opencode, needs: node ? '' : 'Node.js', configured: fs.existsSync(opencodeConfigPath()) && /"ollama"/.test(safeRead(opencodeConfigPath())) },
    aider: { ...ENGINES.aider, installed: !!aider, exe: aider, needs: python ? '' : 'Python' },
    cline: { ...ENGINES.cline, installed: clineOk, exe: code, vscode: !!code }
  };
  for (const k of Object.keys(out)) out[k].ready = out[k].installed;
  return out;
}
const safeRead = (f) => { try { return fs.readFileSync(f, 'utf8'); } catch (e) { return ''; } };

// ---------- Instalación (devuelve el comando; quien llama decide cómo mostrarlo) ----------
function installCommand(id) {
  if (id === 'opencode') return 'npm install -g opencode-ai --allow-scripts=opencode-ai';   // npm 11+ bloquea el postinstall (descarga el binario) si no se permite
  if (id === 'aider') return 'python -m pip install --user --upgrade uv && python -m uv tool install --force --python 3.12 --with pip aider-chat@latest && python -m uv tool update-shell';   // lo mismo que aider-install, sin depender del PATH
  if (id === 'cline') return '(where code >nul 2>nul || winget install --id Microsoft.VisualStudioCode -e --scope user --accept-package-agreements --accept-source-agreements) && call "%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\bin\\code.cmd" --install-extension ' + CLINE_ID + ' --force';
  throw new Error('Motor desconocido: ' + id);
}

// ---------- Contexto: OpenCode y Aider necesitan ventanas grandes; Ollama usa 2-4k por defecto ----------
// Crea (sin ocupar disco extra: comparte los archivos del modelo) una variante "kitsu-<modelo>-<N>k" con num_ctx fijo.
async function ctxVariant(model, numCtx = 32768) {
  const base = String(model).replace(/:latest$/, '');
  const name = ('kitsu-' + base.replace(/[:/]/g, '-') + '-' + Math.round(numCtx / 1024) + 'k').toLowerCase();
  try {
    const tags = await fetch(OLLAMA + '/api/tags', { signal: AbortSignal.timeout(5000) }).then((r) => r.json());
    if ((tags.models || []).some((m) => m.name === name || m.name === name + ':latest')) return name;
    const r = await fetch(OLLAMA + '/api/create', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, from: model, parameters: { num_ctx: numCtx }, stream: false }), signal: AbortSignal.timeout(120000) });
    if (!r.ok) return model;
    return name;
  } catch (e) { return model; }
}

// ---------- OpenCode ----------
function opencodeConfigPath() { return home('.config', 'opencode', 'opencode.json'); }
/** Añade/actualiza el proveedor "ollama" en la config global de OpenCode sin tocar lo demás. */
async function configureOpencode(modelNames) {
  const f = opencodeConfigPath();
  let cfg = {}; try { cfg = JSON.parse(safeRead(f) || '{}'); } catch (e) { fs.copyFileSync(f, f + '.bak'); cfg = {}; }
  cfg.$schema = cfg.$schema || 'https://opencode.ai/config.json';
  cfg.provider = cfg.provider || {};
  const prov = cfg.provider.ollama || { npm: '@ai-sdk/openai-compatible', name: 'Ollama (local, Kitsu)', options: { baseURL: OLLAMA.replace(/\/$/, '') + '/v1' }, models: {} };
  prov.models = prov.models || {};
  for (const n of [].concat(modelNames || [])) prov.models[n] = { name: n + ' (local)' };
  cfg.provider.ollama = prov;
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify(cfg, null, 2));
  return f;
}
// Permisos para tareas sin supervisión: trabaja libre en la carpeta, pero nunca borra, publica ni sale de ella.
const OPENCODE_PERMISSION = { edit: 'allow', read: 'allow', glob: 'allow', grep: 'allow', webfetch: 'allow', external_directory: 'deny',
  bash: { '*': 'allow', 'rm *': 'deny', 'rmdir *': 'deny', 'del *': 'deny', 'rd *': 'deny', 'Remove-Item *': 'deny', 'git push*': 'deny', 'git reset --hard*': 'deny', 'git clean*': 'deny', 'format *': 'deny', 'shutdown*': 'deny', 'npm publish*': 'deny', 'gh *': 'deny' } };

// ---------- Aider ----------
function aiderArgs(model, task, { numCtx = 32768 } = {}) {
  return ['--model', 'ollama_chat/' + model, '--message', task, '--yes-always', '--no-pretty', '--no-stream', '--no-auto-commits', '--no-show-model-warnings', '--no-check-update', '--analytics-disable', '--no-gitignore', '--map-tokens', '1024', '--edit-format', 'whole'];
}
function aiderSettings(folder, model, numCtx) {
  // .aider.model.settings.yml en la carpeta del proyecto: ventana de contexto fija para Ollama
  const f = path.join(folder, '.aider.model.settings.yml');
  if (fs.existsSync(f)) return;
  try { fs.writeFileSync(f, `- name: ollama_chat/${model}\n  extra_params:\n    num_ctx: ${numCtx}\n`); } catch (e) {}
}

/**
 * Ejecuta una tarea con un motor externo en la carpeta del proyecto, transmitiendo la salida línea a línea.
 * Devuelve { ok, code, output, summary, ms, cmd }.
 */
async function runTask(id, { folder, task, model, signal, onLine, numCtx = 32768 }) {
  const eng = (await detect())[id];
  if (!eng || !eng.installed) throw new Error(`${ENGINES[id] ? ENGINES[id].name : id} no está instalado. Instálalo desde Modelos → Agentes de programación.`);
  if (id === 'cline') throw new Error('Cline trabaja dentro de VS Code: usa «Abrir en VS Code» y escríbele la tarea en el panel de Cline.');
  const t0 = Date.now();
  const useModel = await ctxVariant(model, numCtx);
  let file, args, env = { ...process.env, TERM: 'dumb', OLLAMA_API_BASE: OLLAMA, NO_COLOR: '1', FORCE_COLOR: '0', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' };
  if (id === 'opencode') {
    await configureOpencode([useModel, model]);
    file = eng.exe; args = ['run', '--model', 'ollama/' + useModel, '--dir', folder, '--auto', task];
    env.OPENCODE_PERMISSION = JSON.stringify(OPENCODE_PERMISSION);
  } else if (id === 'aider') {
    aiderSettings(folder, useModel, numCtx);
    file = eng.exe; args = aiderArgs(useModel, task, { numCtx });
    if (!fs.existsSync(path.join(folder, '.git'))) args.push('--no-git');   // nunca crea un repositorio por su cuenta
  } else throw new Error('Motor desconocido: ' + id);
  const shown = path.basename(file) + ' ' + args.map((a) => (a === task ? '"' + (task.length > 60 ? task.slice(0, 57) + '…' : task) + '"' : /\s/.test(a) ? '"' + a + '"' : a)).join(' ');
  if (onLine) onLine({ kind: 'cmd', text: shown });
  return new Promise((resolve) => {
    const p = isCmd(file) ? spawn('cmd.exe', cmdArgs(file, args), { cwd: folder, env, windowsHide: true, ...VERB, stdio: ['ignore', 'pipe', 'pipe'] }) : spawn(file, args, { cwd: folder, env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });   // sin entrada: OpenCode leería stdin y se quedaría esperando
    let out = '', buf = '';
    const strip = (s) => s.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').replace(/\x1b\][^\x07]*\x07/g, '').replace(/\r(?!\n)/g, '\n');
    const feed = (d) => { const s = strip(d.toString('utf8')); out += s; buf += s; const parts = buf.split('\n'); buf = parts.pop(); for (const l of parts) if (l.trim() && onLine) onLine({ kind: 'out', text: l }); if (out.length > 400000) out = out.slice(-300000); };
    p.stdout.on('data', feed); p.stderr.on('data', feed);
    const kill = () => { try { if (IS_WIN) spawn('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }); else p.kill('SIGTERM'); } catch (e) {} };
    if (signal) { if (signal.aborted) kill(); else signal.addEventListener('abort', kill, { once: true }); }
    const timer = setTimeout(kill, 30 * 60 * 1000);
    p.on('error', (e) => { clearTimeout(timer); resolve({ ok: false, code: -1, output: out + '\n' + e.message, summary: 'No pude arrancar ' + eng.name + ': ' + e.message, ms: Date.now() - t0, cmd: shown, model: useModel }); });
    p.on('close', (code) => {
      clearTimeout(timer);
      if (buf.trim() && onLine) onLine({ kind: 'out', text: buf });
      resolve({ ok: code === 0, code, output: out, summary: summarize(id, out, code, signal && signal.aborted), ms: Date.now() - t0, cmd: shown, model: useModel });
    });
  });
}
function summarize(id, out, code, aborted) {
  if (aborted) return 'Detenido por ti.';
  const lines = String(out).split('\n').map((l) => l.trimEnd()).filter((l) => l.trim());
  const noise = /^(Analytics have been|Can't initialize prompt|Windows console|cmd\.exe instead|that is compiled for Cygwin|Aider v|Model:|Git repo:|Repo-map:|Use \/help|Tokens:|Cost:|Main model:|Weak model:|Added .* to the chat|Warning:|https?:\/\/aider|Can't initialize prompt|─+|> )/;
  const keep = lines.filter((l) => !noise.test(l.trim()));
  const tail = keep.slice(-40).join('\n').trim();
  return (tail || (code === 0 ? 'Terminó sin mensajes.' : 'Terminó con código ' + code + '.')).slice(-6000);
}

/** Abre el motor en modo interactivo (ventana de terminal o VS Code). */
async function openInteractive(id, folder, model, openTerminal) {
  const eng = (await detect())[id];
  if (!eng || !eng.installed) throw new Error((ENGINES[id] || { name: id }).name + ' no está instalado.');
  if (id === 'cline') { spawn('cmd.exe', cmdArgs(eng.exe, [folder]), { ...VERB, detached: true, stdio: 'ignore', windowsHide: true }).unref(); return { ok: true, hint: 'En VS Code abre Cline (icono del robot) → ⚙ Ajustes → API Provider: Ollama · Base URL http://localhost:11434 · modelo ' + model + '.' }; }
  const useModel = await ctxVariant(model);
  if (id === 'opencode') { await configureOpencode([useModel, model]); openTerminal(folder, `opencode --model ollama/${useModel}`, 'OpenCode · ' + path.basename(folder)); }
  if (id === 'aider') { aiderSettings(folder, useModel, 32768); openTerminal(folder, `set OLLAMA_API_BASE=${OLLAMA}&& aider --model ollama_chat/${useModel} --no-show-model-warnings`, 'Aider · ' + path.basename(folder)); }
  return { ok: true, hint: '' };
}

module.exports = { ENGINES, detect, installCommand, runTask, openInteractive, configureOpencode, ctxVariant, aiderArgs, summarize, OPENCODE_PERMISSION, CLINE_ID };
