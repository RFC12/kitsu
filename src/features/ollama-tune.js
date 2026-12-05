// Ajuste automático de Ollama para el PC del usuario: sin bajones ni recargas.
//  · Un único tamaño de contexto para todo Kitsu (cambiarlo obliga a Ollama a recargar el modelo).
//  · Flash attention + caché KV en q8 (la mitad de memoria) para que el modelo quepa entero en la GPU.
//  · Una sola IA cargada a la vez en GPUs medianas (no se reparten la VRAM).
//  · El modelo se queda cargado 30 min y se precarga al abrir Kitsu.
'use strict';
const { execFile, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const GB = 1024 ** 3;

/** Perfil según la VRAM y el tamaño del modelo principal. */
function profile({ vram = 0, ram = 0 } = {}, modelBytes = 6.1 * GB) {
  const spare = vram - modelBytes * 1.08 - 1.4 * GB;   // en memoria ocupa ~8 % más que el archivo                // margen: escritorio de Windows + búferes de cálculo y de imágenes
  // Caché KV en q8 de un modelo 7-9B ≈ 75 KB por token
  const perTok = 75 * 1024;
  let ctx = 4096;
  for (const c of [8192, 12288, 16384, 24576, 32768]) if (spare >= c * perTok) ctx = c;
  if (vram >= 7.5 * GB) ctx = Math.max(ctx, 8192);           // 8k es el mínimo útil para el agente y la traducción (solo +0,3 GB frente a 4k)
  if (!vram) ctx = ram >= 24 * GB ? 8192 : 4096;               // sin GPU: CPU/RAM
  const env = {
    OLLAMA_FLASH_ATTENTION: '1',
    OLLAMA_KV_CACHE_TYPE: vram && vram < 20 * GB ? 'q8_0' : 'f16',
    OLLAMA_MAX_LOADED_MODELS: vram < 20 * GB ? '1' : '2',
    OLLAMA_NUM_PARALLEL: '1',
    OLLAMA_KEEP_ALIVE: '30m'
  };
  return { ctx, env, keepAlive: '30m', why: vram ? `GPU de ${(vram / GB).toFixed(0)} GB: modelo y contexto de ${ctx / 1024}k caben enteros en la GPU` : 'sin GPU dedicada: contexto moderado para la RAM' };
}

const readUserEnv = (name) => new Promise((res) => execFile('reg', ['query', 'HKCU\\Environment', '/v', name], { windowsHide: true, encoding: 'utf8' }, (e, out) => { const m = /REG_\w+\s+(.*)$/m.exec(out || ''); res(m ? m[1].trim() : ''); }));
const setUserEnv = (name, val) => new Promise((res) => execFile('setx', [name, val], { windowsHide: true }, () => res()));

/** Aplica las variables a tu usuario (persistentes) y a este proceso. Devuelve true si cambió algo. */
async function applyEnv(env) {
  let changed = false;
  for (const [k, v] of Object.entries(env)) {
    process.env[k] = v;
    if (process.platform !== 'win32') continue;
    if ((await readUserEnv(k)) !== v) { await setUserEnv(k, v); changed = true; }
  }
  return changed;
}

/** Reinicia Ollama para que lea la nueva configuración (solo cuando cambió algo). */
async function restartOllama(ollamaExe) {
  if (process.platform !== 'win32') return;
  await new Promise((r) => execFile('taskkill', ['/IM', 'ollama app.exe', '/F'], { windowsHide: true }, () => r()));
  await new Promise((r) => execFile('taskkill', ['/IM', 'ollama.exe', '/F'], { windowsHide: true }, () => r()));
  await new Promise((r) => setTimeout(r, 1200));
  const app = ollamaExe ? path.join(path.dirname(ollamaExe), 'ollama app.exe') : '';
  if (app && fs.existsSync(app)) spawn(app, [], { detached: true, stdio: 'ignore', env: process.env }).unref();
  else if (ollamaExe) spawn(ollamaExe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true, env: process.env }).unref();
}

/** Modelo principal: el mejor "todo en uno" instalado (ve imágenes, usa herramientas y razona). */
// Variante instruct primero: la «thinking» razona siempre (aunque se le pida que no) y eso se nota como bajón
const MAIN_PREF = [/^qwen3-vl:8b-instruct/, /^qwen3-vl:\d+b-instruct/, /^qwen3-vl:8b/, /^qwen3-vl/, /^qwen2\.5vl:7b/, /^gemma3:12b/, /^qwen3:8b/, /^qwen3/, /^qwen2\.5:7b/];
/** Variante que razona (para el interruptor «Razonar»). */
function pickThink(names, main) { const base = String(main || '').replace(/-instruct.*$/, ''); return names.find((n) => n === base || n === base + '-thinking') || names.find((n) => /^qwen3-vl:\d+b(-thinking)?$/.test(n)) || ''; }
/** Modelo pesado para el agente de programación (Qwen4 MoE si está instalado). */
const AGENT_PREF = [/^qwen4:35b-a3b/, /qwen4-35b-a3b/i, /^qwen4/, /qwen3-coder:30b/, /glm-4\.\d+-flash/, /gpt-oss:20b/];
function pickAgent(names) { for (const re of AGENT_PREF) { const n = names.find((x) => re.test(x)); if (n) return n; } return ''; }
function pickMain(names) { for (const re of MAIN_PREF) { const n = names.find((x) => re.test(x)); if (n) return n; } return ''; }

module.exports = { profile, applyEnv, restartOllama, pickMain, pickThink, pickAgent, MAIN_PREF };
