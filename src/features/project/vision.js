// Visión local: describe imágenes y capturas de pantalla con un modelo de Ollama que vea (qwen2.5vl, gemma3, llava…).
'use strict';
const models = require('./models');
const { ollamaChat } = require('./agent');

const PREF = [/qwen3-vl/, /qwen2\.5vl|qwen.*vl/, /gemma3/, /llama3\.2-vision/, /minicpm-v/, /llava/, /moondream/];

async function pickVisionModel(preferred) {
  const inst = await models.installed().catch(() => []);
  const vis = inst.filter((m) => m.vision);
  if (preferred && vis.some((m) => m.name === preferred)) return preferred;
  for (const re of PREF) { const m = vis.find((x) => re.test(x.name)); if (m) return m.name; }
  return vis[0] ? vis[0].name : '';
}

const NO_VISION = 'No tienes instalado un modelo que pueda ver imágenes. Instálalo gratis desde Kitsu → Modelos (recomendado: **qwen2.5vl:7b**, ~6 GB) o con `ollama pull qwen2.5vl:7b`.';

/** Describe una o varias imágenes (base64). Devuelve { ok, model, text }. */
async function describe(images, question, { model, signal, numCtx = +process.env.KITSU_NUM_CTX || 8192 } = {}) {
  const m = model || await pickVisionModel(process.env.KITSU_MAIN_MODEL);
  if (!m) return { ok: false, model: '', text: NO_VISION };
  const prompt = (question && String(question).trim() ? String(question).trim() + '\n\n' : 'Describe la imagen con detalle.\n\n') +
    'Responde en español. Describe SOLO lo que realmente se ve: transcribe exactamente los textos visibles, números, mensajes de error, ventanas y elementos. Si algo no se lee bien o no estás seguro, dilo en lugar de adivinar.';
  const r = await ollamaChat({ model: m, messages: [{ role: 'user', content: prompt, images: [].concat(images) }], keep_alive: process.env.KITSU_KEEP_ALIVE || '30m', think: false, options: { temperature: 0.1, num_ctx: numCtx, num_predict: 1500 } }, { signal });
  return { ok: true, model: m, text: String(r.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim() || '(el modelo no devolvió texto)' };
}

module.exports = { pickVisionModel, describe, NO_VISION };
