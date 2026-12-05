'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs'); const os = require('os'); const path = require('path');
const E = require('../src/features/project/engines');

test('motores: catálogo y comandos de instalación', () => {
  assert.deepStrictEqual(Object.keys(E.ENGINES), ['kitsu', 'opencode', 'aider', 'cline']);
  assert.match(E.installCommand('opencode'), /npm install -g opencode-ai --allow-scripts=opencode-ai/);
  assert.match(E.installCommand('aider'), /uv tool install .*aider-chat/);
  assert.match(E.installCommand('cline'), /saoudrizwan\.claude-dev/);
});
test('aider: modo no interactivo y sin commits automáticos', () => {
  const a = E.aiderArgs('qwen2.5-coder:7b', 'arregla el bug');
  assert.ok(a.includes('--yes-always') && a.includes('--no-auto-commits'));
  assert.strictEqual(a[a.indexOf('--model') + 1], 'ollama_chat/qwen2.5-coder:7b');
  assert.strictEqual(a[a.indexOf('--message') + 1], 'arregla el bug');
});
test('opencode: añade Ollama a la config sin borrar lo que ya había', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-')); const old = os.homedir;
  os.homedir = () => tmp;
  try {
    const f = path.join(tmp, '.config', 'opencode', 'opencode.json');
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, JSON.stringify({ theme: 'tokyonight', provider: { otro: { name: 'X' } } }));
    await E.configureOpencode(['qwen2.5-coder:7b']);
    const c = JSON.parse(fs.readFileSync(f, 'utf8'));
    assert.strictEqual(c.theme, 'tokyonight'); assert.ok(c.provider.otro);
    assert.strictEqual(c.provider.ollama.npm, '@ai-sdk/openai-compatible');
    assert.match(c.provider.ollama.options.baseURL, /11434\/v1$/);
    assert.ok(c.provider.ollama.models['qwen2.5-coder:7b']);
  } finally { os.homedir = old; }
});
test('opencode: los permisos sin supervisión bloquean borrar y publicar', () => {
  const b = E.OPENCODE_PERMISSION.bash;
  for (const k of ['rm *', 'del *', 'Remove-Item *', 'git push*', 'gh *']) assert.strictEqual(b[k], 'deny', k);
  assert.strictEqual(E.OPENCODE_PERMISSION.external_directory, 'deny');
});
test('resumen: quita el ruido de Aider', () => {
  const s = E.summarize('aider', 'Aider v0.86\nModel: ollama_chat/x\nTokens: 2k sent\nCambié src/app.js para validar el correo.\n', 0, false);
  assert.strictEqual(s, 'Cambié src/app.js para validar el correo.');
});
test('ajuste de Ollama: contexto único según la VRAM y modelo principal instruct', () => {
  const T = require('../src/features/ollama-tune'); const GB = 1024 ** 3;
  assert.strictEqual(T.profile({ vram: 8 * GB }, 6.1 * GB).ctx, 8192);
  assert.ok(T.profile({ vram: 16 * GB }, 6.1 * GB).ctx >= 24576);
  assert.strictEqual(T.profile({ vram: 8 * GB }).env.OLLAMA_KV_CACHE_TYPE, 'q8_0');
  assert.strictEqual(T.profile({ vram: 8 * GB }).env.OLLAMA_MAX_LOADED_MODELS, '1');
  assert.strictEqual(T.pickMain(['qwen2.5:7b', 'qwen3-vl:8b', 'qwen3-vl:8b-instruct']), 'qwen3-vl:8b-instruct');
  assert.strictEqual(T.pickThink(['qwen3-vl:8b', 'qwen3-vl:8b-instruct'], 'qwen3-vl:8b-instruct'), 'qwen3-vl:8b');
});
test('router: el modelo principal se usa en todas las rutas compatibles', () => {
  const { chooseModel } = require('../src/features/project/router');
  const inst = [{ name: 'qwen2.5-coder:7b', tools: true }, { name: 'qwen3-vl:8b-instruct', tools: true, vision: true }];
  for (const route of ['chat', 'pc', 'agent', 'vision']) assert.strictEqual(chooseModel({ route, kind: 'general' }, inst, { preferred: 'qwen3-vl:8b-instruct' }).model, 'qwen3-vl:8b-instruct', route);
});
test('almacenamiento: escanea, encuentra pesados y duplicados idénticos (no solo mismo tamaño)', async () => {
  const S = require('../src/features/storage');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-'));
  const a = Buffer.alloc(2 * 1024 * 1024, 7), b = Buffer.alloc(2 * 1024 * 1024, 9);
  fs.mkdirSync(path.join(dir, 'x')); fs.writeFileSync(path.join(dir, 'uno.bin.txt'), a); fs.writeFileSync(path.join(dir, 'x', 'copia.txt'), a); fs.writeFileSync(path.join(dir, 'otro.txt'), b);
  const r = await S.scan(dir, {});
  assert.strictEqual(r.files, 3);
  assert.ok(r.big[0].s >= 2 * 1024 * 1024);
  const d = await S.duplicates(r.dupCands, { includeSystem: true });   // la carpeta temporal de Windows está en AppData (excluida por defecto)
  assert.strictEqual(d.length, 1);
  assert.strictEqual(d[0].files.length, 2);
  assert.ok(!d[0].files.some((x) => /otro/.test(x.f)), 'mismo tamaño pero distinto contenido no es duplicado');
  assert.ok(S.JUNK.every((j) => j.id && j.name));
});
