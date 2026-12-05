// Modelos locales de Ollama: los instalados (nombre exacto, tamaño, capacidades), candidatos recomendados,
// descarga con progreso (solo si tú la pides) y prueba real de llamadas a herramientas.
'use strict';
const { OLLAMA, ollamaChat } = require('./agent');

const GB = 1024 ** 3;
// Tamaños aproximados de descarga (Q4) para que veas el peso antes de bajar nada.
const CANDIDATES = [
  // Qwen (Alibaba)
  { name: 'qwen3:4b', size: 2.5 * GB, role: 'Punto de partida ligero', use: 'Tareas rápidas, PCs con poca memoria', tools: true },
  { name: 'qwen2.5-coder:7b', size: 4.7 * GB, role: 'Escribir funciones y proponer parches', use: 'Programación diaria', tools: true },
  { name: 'qwen3:8b', size: 5.2 * GB, role: 'Equilibrio velocidad/calidad', use: 'Herramientas + razonamiento', tools: true },
  // DeepSeek
  { name: 'deepseek-r1:8b', size: 5.2 * GB, role: 'Diagnosticar errores y revisar soluciones', use: 'Ideal como revisor (razona)', tools: false },
  { name: 'deepseek-coder-v2:16b', size: 8.9 * GB, role: 'Código (MoE 16B, rápido para su tamaño)', use: 'Usa el protocolo JSON de Kitsu', tools: false },
  { name: 'gpt-oss:20b', size: 14 * GB, role: 'Programación con herramientas (OpenAI)', use: 'Necesita ~16 GB de memoria', tools: true },
  { name: 'qwen3-coder:30b', size: 19 * GB, role: 'Proyectos grandes', use: 'Para equipos potentes (MoE 30B)', tools: true },
  // GLM (Zhipu / Z.ai)
  { name: 'glm-4.7-flash', size: 19 * GB, role: 'Agente de código con herramientas y razonamiento', use: 'MoE 30B · contexto 198K · equipos potentes', tools: true },
  { name: 'qwen4:35b-a3b-q2', pull: 'hf.co/bartowski/Qwen4-35B-A3B-GGUF:Q2_K', size: 26.3 * GB, role: 'Agente de programación y respuestas profundas', use: 'Qwen4 MoE 35B (3B activos) · GPU + RAM · ideal para optimizar juegos, apps y ports', tools: true, agent: true },
  { name: 'qwen3-vl:8b-instruct', size: 6.2 * GB, role: 'Todo en uno: chat, visión y herramientas', use: 'Modelo principal recomendado: ve imágenes, usa herramientas y responde al instante', tools: true, vision: true },
  { name: 'qwen2.5vl:7b', size: 6 * GB, role: 'Ver imágenes y capturas', use: 'Analizar imágenes en el chat', tools: false, vision: true },
  { name: 'qwen2.5vl:3b', size: 3.2 * GB, role: 'Ver imágenes (ligero)', use: 'Imágenes y capturas en PCs con poca memoria o poco disco', tools: false, vision: true }
];

async function api(route, body, ms = 15000) {
  const r = await fetch(OLLAMA + route, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('Ollama HTTP ' + r.status + ': ' + (await r.text().catch(() => '')).slice(0, 200));
  return r.json();
}

async function up() { try { await api('/api/version', null, 2500); return true; } catch (e) { try { await api('/api/tags', null, 2500); return true; } catch (e2) { return false; } } }
async function version() { try { return (await api('/api/version', null, 2500)).version || ''; } catch (e) { return ''; } }

const showCache = new Map();
async function show(name) {
  if (showCache.has(name)) return showCache.get(name);
  let info = { capabilities: [], ctx: 0, family: '' };
  try {
    const j = await api('/api/show', { model: name }, 12000);
    const mi = j.model_info || {};
    const ctxKey = Object.keys(mi).find((k) => /context_length$/.test(k));
    info = { capabilities: j.capabilities || [], ctx: ctxKey ? mi[ctxKey] : 0, family: (j.details && j.details.family) || '', template: String(j.template || '') };
    if (!info.capabilities.length) {   // Ollama antiguo: deduce por la plantilla
      if (/\.Tools|tool_call/i.test(info.template)) info.capabilities.push('tools');
      if (/vl|vision|llava|moondream|minicpm-v|gemma3/i.test(name)) info.capabilities.push('vision');
    }
    delete info.template;
  } catch (e) {}
  showCache.set(name, info);
  return info;
}

async function installed() {
  const j = await api('/api/tags');
  const list = [];
  for (const m of (j.models || []).filter((x) => !/^kitsu-/.test(x.name))) {   // variantes internas de contexto: no se muestran
    const s = await show(m.name);
    list.push({
      name: m.name, size: m.size || 0, params: (m.details && m.details.parameter_size) || '', quant: (m.details && m.details.quantization_level) || '',
      family: (m.details && m.details.family) || s.family, modified: m.modified_at || '', ctx: s.ctx || 0,
      tools: s.capabilities.includes('tools'), vision: s.capabilities.includes('vision'), thinking: s.capabilities.includes('thinking'),
      embedding: s.capabilities.includes('embedding') || /embed/i.test(m.name)
    });
  }
  return list.filter((m) => !m.embedding);
}

// Qué hay cargado ahora mismo en memoria (y cuánto ocupa en VRAM)
async function loaded() { try { return ((await api('/api/ps', null, 4000)).models || []).map((m) => ({ name: m.name, size: m.size, vram: m.size_vram || 0, until: m.expires_at })); } catch (e) { return []; } }

function candidates(installedList) {
  const names = new Set((installedList || []).map((m) => m.name));
  return CANDIDATES.map((c) => {
    const inst = (installedList || []).find((m) => m.name === c.name || m.name === c.name + ':latest');
    return { ...c, installed: !!inst || names.has(c.name), exactName: inst ? inst.name : c.name, realSize: inst ? inst.size : 0 };
  });
}

// Descarga con progreso. Solo se llama cuando el usuario pulsa "Descargar".
async function pull(name, onProgress, signal) {
  const res = await fetch(OLLAMA + '/api/pull', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name, stream: true }), signal });
  if (!res.ok) throw new Error('No pude descargar: HTTP ' + res.status);
  const rd = res.body.getReader(); const dec = new TextDecoder(); let buf = '', lastErr = '';
  for (;;) {
    const { value, done } = await rd.read(); if (done) break;
    buf += dec.decode(value, { stream: true }); let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (!l) continue;
      try { const j = JSON.parse(l); if (j.error) lastErr = j.error; onProgress && onProgress({ status: j.status || '', completed: j.completed || 0, total: j.total || 0 }); } catch (e) {}
    }
  }
  showCache.delete(name);
  if (lastErr) throw new Error(lastErr);
  return true;
}
async function remove(name) { const r = await fetch(OLLAMA + '/api/delete', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: name }) }); showCache.delete(name); return r.ok; }

// Prueba real: ¿el modelo sabe pedir una herramienta con los argumentos correctos?
async function toolCheck(name, { numCtx = 4096, keepAlive = '5m', signal, _nothink } = {}) {
  const t0 = Date.now();
  const tools = [{ type: 'function', function: { name: 'read_file', description: 'Read a file of the project', parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] } } },
    { type: 'function', function: { name: 'run_command', description: 'Run a shell command', parameters: { type: 'object', properties: { command: { type: 'string' } }, required: ['command'] } } }];
  const messages = [{ role: 'system', content: 'You are a coding agent. Use the tools. Do not explain.' }, { role: 'user', content: 'Read the file src/app.js using the read_file tool.' }];
  const res = { model: name, native: false, json: false, ms: 0, detail: '', when: new Date().toISOString() };
  try {
    const body = { model: name, messages, tools, keep_alive: keepAlive, options: { temperature: 0, num_ctx: numCtx, num_predict: 300 } };
    if (!_nothink) body.think = /gpt-oss/.test(name) ? 'low' : false;
    const r = await ollamaChat(body, { signal });
    const c = (r.toolCalls || [])[0];
    if (c && c.function && c.function.name === 'read_file') {
      let a = c.function.arguments; if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = {}; } }
      res.native = /src[\\/]app\.js$/.test(String(a.path || ''));
      res.detail = res.native ? 'Llama herramientas de forma nativa ✓' : 'Llamó a la herramienta con argumentos raros';
    } else if (/read_file/.test(r.content || '')) { res.detail = 'Escribe la llamada como texto (Kitsu la interpreta igual)'; res.json = true; }
  } catch (e) {
    const msg = String(e.body || e.message);
    if (/does not support thinking/i.test(msg) && !_nothink) { return toolCheck(name, { numCtx, keepAlive, signal, _nothink: true }); }
    res.detail = /does not support tools/i.test(msg) ? 'Sin herramientas nativas: usará el protocolo JSON de Kitsu' : 'Error: ' + msg.slice(0, 160);
  }
  if (!res.native && !res.json) {
    try {
      const r = await ollamaChat({ model: name, format: 'json', keep_alive: keepAlive, options: { temperature: 0, num_ctx: numCtx, num_predict: 300 },
        messages: [{ role: 'system', content: 'Reply ONLY with JSON {"tool":"<name>","args":{...}}. Tools: read_file(path), run_command(command).' }, { role: 'user', content: 'Read the file src/app.js.' }] }, { signal });
      const j = JSON.parse(String(r.content).replace(/<think>[\s\S]*?<\/think>/g, '').trim() || '{}');
      res.json = (j.tool === 'read_file' || j.name === 'read_file') && /src[\\/]app\.js$/.test(String((j.args || j.arguments || {}).path || ''));
      if (res.json) res.detail = (res.detail ? res.detail + ' · ' : '') + 'Protocolo JSON de Kitsu ✓';
    } catch (e) { res.detail = (res.detail || '') + ' · JSON: ' + String(e.message).slice(0, 80); }
  }
  res.ms = Date.now() - t0;
  res.ok = res.native || res.json;
  return res;
}

module.exports = { installed, loaded, candidates, pull, remove, toolCheck, show, up, version, CANDIDATES, GB };
