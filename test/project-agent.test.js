// Pruebas del modo Proyecto con un Ollama falso: herramientas reales sobre una copia del proyecto de prueba.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const mock = require('./mock-ollama');

const TEMPLATE = path.join(__dirname, '..', 'src', 'features', 'project', 'bench-template');
function copyDir(a, b) { fs.mkdirSync(b, { recursive: true }); for (const e of fs.readdirSync(a, { withFileTypes: true })) { const s = path.join(a, e.name), d = path.join(b, e.name); if (e.isDirectory()) copyDir(s, d); else fs.copyFileSync(s, d); } }
function freshCopy() { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'kitsu-test-')); copyDir(TEMPLATE, d); return d; }

let srv;
test.before(async () => { srv = await mock.start(0); process.env.KITSU_OLLAMA_URL = 'http://127.0.0.1:' + srv.port; });
test.after(() => srv.server.close());
const load = () => { delete require.cache[require.resolve('../src/features/project/agent')]; return require('../src/features/project/agent'); };
const { createWorkspace, classifyCommand, scrub } = require('../src/features/project/workspace');

for (const model of ['mock-coder:7b', 'mock-texty:7b', 'mock-json:3b']) {
  test('el agente encuentra el fallo, edita y verifica · ' + model, async () => {
    const dir = freshCopy();
    const events = [];
    const ws = createWorkspace(dir, { onEvent: (e) => events.push(e), confirm: async () => false });
    const { runTask } = load();
    const rep = await runTask({ ws, model, task: 'Encuentra por qué falla la prueba, corrígela y verifica.', numCtx: 8192, onEvent: (e) => events.push(e) });
    assert.strictEqual(rep.status, 'ok', JSON.stringify(rep).slice(0, 500));
    assert.match(fs.readFileSync(path.join(dir, 'src/cart.js'), 'utf8'), /1 - percent \/ 100/);
    assert.ok(rep.lastCommand && rep.lastCommand.exitCode === 0, 'npm test debe salir con 0');
    assert.ok(rep.verified);
    assert.match(rep.diff, /-\s+return roundMoney\(total - percent\);/);
    assert.ok(events.some((e) => e.type === 'edit' && e.file === 'src/cart.js'));
    if (model.includes('json')) assert.strictEqual(rep.mode, 'json');
  });
}

test('el revisor devuelve un veredicto', async () => {
  const { review } = load();
  const r = await review({ model: 'review-r1:8b', task: 't', report: { task: 't', summary: 's', diff: '+a', lastCommand: { command: 'npm test', exitCode: 0, output: 'ok' } } });
  assert.strictEqual(r.verdict, 'ok');
});

test('políticas: rutina sin preguntar, destructivo y fuera de la carpeta piden permiso', () => {
  const root = process.platform === 'win32' ? 'C:\\proj' : '/home/u/proj';
  assert.ok(classifyCommand('npm test', root).routine);
  assert.ok(classifyCommand('git status', root).routine);
  assert.ok(classifyCommand('git commit -m "x"', root).routine);
  assert.ok(!classifyCommand('git push origin main', root).routine);
  assert.ok(!classifyCommand('rm -rf build', root).routine);
  assert.ok(!classifyCommand('gh pr create --title x', root).routine);
  assert.ok(!classifyCommand('type ..\\..\\secreto.txt', root).routine);
  assert.ok(!classifyCommand(process.platform === 'win32' ? 'type C:\\Windows\\win.ini' : 'cat /etc/passwd', root).routine);
});

test('las credenciales no llegan al modelo', () => {
  const t = scrub('token=ghp_abcdefghijklmnopqrstuvwxyz0123456789 y https://user:secreto@github.com/x.git y sk-proj-ABCDEFGHIJKLMNOPQRSTUVWX');
  assert.ok(!/ghp_abc|secreto@|sk-proj-ABC/.test(t), t);
});

test('str_replace tolera espacios y números de línea copiados', async () => {
  const dir = freshCopy();
  const ws = createWorkspace(dir, {});
  const r = await ws.tools.str_replace({ path: 'src/money.js', old_string: '    2  function roundMoney(n) { return Math.round(n * 100) / 100; }   ', new_string: '    2  function roundMoney(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }' });
  assert.ok(r.ok, r.text);
  assert.match(fs.readFileSync(path.join(dir, 'src/money.js'), 'utf8'), /EPSILON/);
  await assert.rejects(ws.tools.str_replace({ path: 'src/money.js', old_string: 'no existe esto', new_string: 'x' }));
});

test('acceso fuera de la carpeta se bloquea si no autorizas', async () => {
  const dir = freshCopy();
  const ws = createWorkspace(dir, { confirm: async () => false });
  await assert.rejects(ws.tools.read_file({ path: '../../etc/hosts' }), /fuera de la carpeta/);
});
