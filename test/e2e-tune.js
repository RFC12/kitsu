// Prueba real del ajuste: node test/e2e-tune.js
'use strict';
const T = require('../src/features/ollama-tune');
const hw = require('../src/features/project/hw');
const models = require('../src/features/project/models');
const { execSync } = require('child_process');
(async () => {
  const inst = await models.installed(); const main = T.pickMain(inst.map((m) => m.name));
  const info = await hw.probe(); const mm = inst.find((m) => m.name === main);
  const pr = T.profile({ vram: info.vram, ram: require('os').totalmem() }, mm.size);
  console.log(`Modelo principal: ${main} · VRAM ${(info.vram / 1024 ** 3).toFixed(1)} GB · contexto ${pr.ctx} · ${pr.why}`);
  console.log('Variables:', JSON.stringify(pr.env));
  const changed = await T.applyEnv(pr.env);
  console.log('¿Cambió la configuración de Ollama?', changed);
  if (changed) { await T.restartOllama(execSync('where ollama').toString().split(/\r?\n/)[0].trim()); for (let i = 0; i < 20; i++) { try { await fetch('http://127.0.0.1:11434/api/tags'); break; } catch (e) { await new Promise((r) => setTimeout(r, 1000)); } } }
  const ask = async (q, think = false) => { const t0 = Date.now(); const r = await fetch('http://127.0.0.1:11434/api/chat', { method: 'POST', body: JSON.stringify({ model: main, stream: false, think, keep_alive: '30m', messages: [{ role: 'user', content: q }], options: { num_ctx: pr.ctx, num_predict: 120 } }) }).then((x) => x.json()); return { ms: Date.now() - t0, tps: r.eval_count / (r.eval_duration / 1e9), text: (r.message && r.message.content || '').slice(0, 90).replace(/\s+/g, ' ') }; };
  const a = await ask('Di hola en una frase.'); console.log(`1ª respuesta (carga incluida): ${(a.ms / 1000).toFixed(1)} s · ${a.tps.toFixed(0)} tok/s · ${a.text}`);
  const b = await ask('¿Cuánto es 17 × 23? Responde corto.'); console.log(`2ª respuesta (ya cargado): ${(b.ms / 1000).toFixed(1)} s · ${b.tps.toFixed(0)} tok/s · ${b.text}`);
  console.log(execSync('ollama ps').toString());
  console.log(execSync('nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader').toString());
})().catch((e) => console.error('ERROR', e));
