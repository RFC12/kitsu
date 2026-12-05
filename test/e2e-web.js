// Prueba real: búsqueda con fuentes + visión. node test/e2e-web.js "pregunta"
'use strict';
const { createWeb } = require('../src/features/project/web');
const vision = require('../src/features/project/vision');
const { createPcWorkspace } = require('../src/features/project/pc');
if (!process.argv.includes('--answer')) (async () => {
  const q = process.argv[2] || 'cual es la ultima version LTS de node.js';
  const t0 = Date.now();
  const r = await createWeb({}).research(q, { pages: 4, maxChars: 1500 });
  console.log(`BÚSQUEDA «${r.query}» · motores: ${r.engines.join(', ') || 'ninguno'} · ${r.sources.length} fuentes · ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  r.sources.forEach((s, i) => console.log(`  [${i + 1}] ${s.title}\n      ${s.url}\n      ${s.text.replace(/\s+/g, ' ').slice(0, 160)}`));
  const vm = await vision.pickVisionModel();
  console.log('\nMODELO DE VISIÓN: ' + (vm || '(ninguno instalado)'));
  const ws = createPcWorkspace({ vision: (i, qq) => vision.describe(i, qq) });
  const s = await ws.tools.screenshot({ question: '¿Qué programas y ventanas se ven?' });
  console.log('\nCAPTURA: ok=' + s.ok + '\n' + s.text.slice(0, 900));
})().catch((e) => { console.error(e); });
// Respuesta con citas (si Ollama está encendido): node test/e2e-web.js "pregunta" modelo --answer
if (process.argv.includes('--answer')) (async () => {
  const { GROUNDED_SYS } = require('../src/features/project/web');
  const { ollamaChat } = require('../src/features/project/agent');
  const q = process.argv[2]; const model = process.argv[3] || 'qwen2.5:7b';
  const r = await createWeb({}).research(q, { pages: 4, maxChars: 2500 });
  const ctx = r.sources.map((x, i) => `[${i + 1}] ${x.title}\n${x.url}\n${x.text}`).join('\n\n---\n\n');
  const a = await ollamaChat({ model, messages: [{ role: 'system', content: 'Eres Kitsu. Responde en español.' + GROUNDED_SYS }, { role: 'system', content: 'Fuentes web:\n\n' + ctx }, { role: 'user', content: q }], options: { temperature: 0.2, num_ctx: 8192 } });
  console.log('\nRESPUESTA CON FUENTES (' + model + '):\n' + a.content + '\n\nFuentes:\n' + r.sources.map((x, i) => `${i + 1}. ${x.url}`).join('\n'));
})().catch((e) => console.error('answer:', e.message));
