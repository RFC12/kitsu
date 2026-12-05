// Prueba real de un motor externo: node test/e2e-engine.js opencode|aider modelo
'use strict';
const fs = require('fs'); const os = require('os'); const path = require('path');
const E = require('../src/features/project/engines');
(async () => {
  const id = process.argv[2] || 'aider', model = process.argv[3] || 'qwen2.5-coder:7b';
  console.log('MOTORES:', Object.values(await E.detect()).map((x) => `${x.name}=${x.installed ? 'sí' : 'no'}`).join(' · '));
  const dir = path.join(os.tmpdir(), 'kitsu-engine-' + id); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir);
  fs.writeFileSync(path.join(dir, 'suma.js'), 'function suma(a, b) {\n  return a - b;\n}\nmodule.exports = suma;\n');
  const t0 = Date.now();
  const r = await E.runTask(id, { folder: dir, model, task: 'En suma.js la función suma resta en vez de sumar. Corrígela para que devuelva a + b.', numCtx: 16384, onLine: (l) => process.stdout.write('  │ ' + l.text.slice(0, 150) + '\n') });
  console.log(`\nCÓDIGO ${r.code} · ${((Date.now() - t0) / 1000).toFixed(0)} s · modelo ${r.model}\nRESUMEN:\n${r.summary.slice(-800)}\n\nsuma.js ahora:\n${fs.readFileSync(path.join(dir, 'suma.js'), 'utf8')}`);
  console.log('RESULTADO: ' + (require(path.join(dir, 'suma.js'))(2, 3) === 5 ? '✔ suma(2,3) = 5' : '✖ sigue mal'));
})().catch((e) => { console.error('ERROR', e.message); });
