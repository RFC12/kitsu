// Prueba real del asistente de PC con tu Ollama: node test/e2e-pc.js "pregunta" [modelo]
'use strict';
const { createPcWorkspace } = require('../src/features/project/pc');
const { runTask } = require('../src/features/project/agent');
(async () => {
  const q = process.argv[2] || '¿Cuánto espacio me queda en mis discos duros?';
  const model = process.argv[3] || 'qwen2.5:7b';
  const ws = createPcWorkspace({ confirm: async (x) => { console.log('  [permiso pedido → NO] ' + x.title + ': ' + x.detail); return false; } });
  const t0 = Date.now();
  const rep = await runTask({ ws, task: q, lang: process.env.KITSU_LANG || undefined, model, numCtx: 8192, maxSteps: 12, onEvent: (e) => { if (e.type === 'tool') console.log('  → ' + e.name + ' ' + JSON.stringify(e.args).slice(0, 90)); if (e.type === 'note') console.log('  ℹ ' + e.text); } });
  console.log('PREGUNTA: ' + q + '\nMODELO: ' + model + ' · ' + rep.status + ' · ' + ((Date.now() - t0) / 1000).toFixed(1) + ' s · herramientas ' + rep.validCalls + '/' + rep.toolCalls + '\n──────────\n' + rep.summary + '\n');
})().catch((e) => { console.error(e); process.exit(1); });
