// Transcripción de Kitsu: archivos (cualquier formato) + audio EN VIVO del PC (loopback),
// con resumen dinámico de temas usando el cerebro local (Ollama).
// Motor: faster-whisper (GPU/CUDA con caída a CPU), vía un entorno Python aislado.
const { execFile, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

module.exports = function createTranscribe(ctx) {
  // ctx: getConfig, scriptsDir(), send(channel,data), notify, sendFox
  let live = null, liveBuf = [], sumTimer = null, charsSinceSum = 0, lastSumAt = 0, summing = false;

  function pyExe() {
    const c = ctx.getConfig();
    if (c.whisperPython && fs.existsSync(c.whisperPython)) return c.whisperPython;
    return path.join(os.homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe');
  }
  const script = (name) => path.join(ctx.scriptsDir(), name);
  const ready = () => { try { return fs.existsSync(pyExe()) && fs.existsSync(script('transcribe.py')); } catch { return false; } };
  const model = () => ctx.getConfig().whisperModel || 'small';
  const liveModel = () => ctx.getConfig().whisperLiveModel || 'medium';  // vivo: 'medium' = máxima precisión; un solo paso = fluido
  const lang = () => ctx.getConfig().whisperLang || 'auto';

  // ---------- Archivo ----------
  function transcribeFile(file, cb) {
    if (!ready()) { ctx.send('tr:status', { error: 'nostt' }); ctx.notify('Kitsu — transcripción', 'Falta instalar el motor. Ejecuta INSTALAR-TRANSCRIPCION.bat una vez.'); return; }
    ctx.send('tr:status', { busy: true, msg: 'Transcribiendo "' + path.basename(file) + '"…' });
    const p = execFile(pyExe(), [script('transcribe.py'), file, model(), lang(), 'auto'], { windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    let buf = '';
    p.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); onFileLine(l, file, cb); } });
    p.on('error', () => ctx.send('tr:status', { error: 'spawn' }));
  }
  function onFileLine(line, file, cb) {
    if (line.startsWith('INFO:')) ctx.send('tr:status', { info: line.slice(5) });
    else if (line.startsWith('SEG:')) { try { ctx.send('tr:file-seg', JSON.parse(line.slice(4))); } catch {} }
    else if (line.startsWith('DONE:')) {
      try {
        const d = JSON.parse(line.slice(5));
        ctx.send('tr:file-done', { file: path.basename(file), text: d.text });
        ctx.send('tr:status', { busy: false, msg: 'Listo ✓' });
        summarize(d.text, (topics) => ctx.send('tr:summary', { topics, final: true }));
        cb && cb(d.text);
      } catch {}
    } else if (line.startsWith('ERR:')) { ctx.send('tr:status', { error: line.slice(4) }); }
  }

  // ---------- En vivo (audio del sistema) ----------
  function startLive() {
    if (live) return;
    if (!ready()) { ctx.send('tr:status', { error: 'nostt' }); ctx.notify('Kitsu — transcripción', 'Falta instalar el motor. Ejecuta INSTALAR-TRANSCRIPCION.bat una vez.'); return; }
    liveBuf = [];
    ctx.send('tr:status', { live: true, msg: 'Iniciando captura del audio del PC…' });
    live = spawn(pyExe(), [script('live_transcribe.py'), liveModel(), lang(), '3.0', '5'], { windowsHide: true });
    let buf = '';
    live.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); onLiveLine(l); } });
    live.on('close', () => { live = null; clearInterval(sumTimer); ctx.send('tr:status', { live: false }); });
    live.on('error', () => { live = null; ctx.send('tr:status', { error: 'spawn' }); });
    clearInterval(sumTimer);
    sumTimer = setInterval(() => { if (liveBuf.length) doLiveSummary(); }, 30000);  // resumen cada 30 s (ligero, no traba)
  }
  function onLiveLine(line) {
    if (line.startsWith('READY:')) { ctx.send('tr:status', { live: true, msg: '🎙️ Escuchando: ' + line.slice(6) }); ctx.sendFox('Estoy escuchando el audio de tu PC y lo voy transcribiendo 🎧'); }
    else if (line.startsWith('INFO:')) ctx.send('tr:status', { info: line.slice(5) });
    else if (line.startsWith('PARTIAL:')) { try { const s = JSON.parse(line.slice(8)); ctx.send('tr:live-partial', { t: s.t || '' }); } catch {} }
    else if (line.startsWith('SEG:')) { try { const s = JSON.parse(line.slice(4)); if (s.t) { liveBuf.push(s.t); charsSinceSum += s.t.length; ctx.send('tr:live-seg', { t: s.t });
      // Resumen DINÁMICO: en cuanto hay bastante texto nuevo (y no muy seguido), actualiza los temas.
      if (charsSinceSum >= 320 && Date.now() - lastSumAt > 15000) doLiveSummary();
    } } catch {} }
    else if (line.startsWith('ERR:')) ctx.send('tr:status', { error: line.slice(4) });
  }
  function stopLive() {
    clearInterval(sumTimer); sumTimer = null;
    if (live) { try { live.kill(); } catch {} live = null; }
    if (liveBuf.length) doLiveSummary();
    ctx.send('tr:status', { live: false, msg: 'Captura detenida' });
  }
  function doLiveSummary() {
    if (summing) return;                 // no encimar llamadas a la IA
    summing = true; lastSumAt = Date.now(); charsSinceSum = 0;
    summarize(liveBuf.join(' ').slice(-6000), (topics, err) => { summing = false; if (topics) ctx.send('tr:summary', { topics }); else if (err) ctx.send('tr:summary', { note: err }); });
  }
  // Resumen MANUAL (botón "Resumir ahora" o pegar un texto). Si llega texto, resume ESE texto.
  function summarizeText(text) {
    const src = (text && text.trim()) ? text.trim() : liveBuf.join(' ');
    if (!src || src.replace(/\s/g, '').length < 20) { ctx.send('tr:summary', { note: 'Pega un texto o deja que Kitsu escuche un poco antes de resumir.' }); return; }
    ctx.send('tr:summary', { note: 'Resumiendo… 🧠' });
    summarize(src.slice(-8000), (topics, err) => { if (topics) ctx.send('tr:summary', { topics }); else ctx.send('tr:summary', { note: err || 'No obtuve resumen.' }); });
  }
  // Vaciar todo (botón Limpiar): borra lo acumulado para que el resumen NO reaparezca con lo viejo.
  function clearLive() {
    liveBuf = []; charsSinceSum = 0; lastSumAt = 0; summing = false;
    ctx.send('tr:summary', { topics: '', cleared: true });
  }

  // ---------- Resumen de temas con Ollama ----------
  async function summarize(text, cb) {
    if (!text || text.replace(/\s/g, '').length < 20) { cb('', ''); return; }
    const c = ctx.getConfig();
    try { if (ctx.ensureOllama) { const ok = await ctx.ensureOllama(); if (!ok) { cb('', 'No pude conectar con Ollama. Ábrelo (o instálalo) para ver los temas.'); return; } } } catch (e) {}
    const prompt = 'A partir de esta transcripción (puede estar en curso), dame un resumen DINÁMICO y breve de los TEMAS que se están tratando, en viñetas cortas y claras en español. No inventes nada que no esté en el texto.\n\nTRANSCRIPCIÓN:\n' + text;
    try {
      const r = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: c.ollamaModel || 'qwen2.5:7b', stream: false, keep_alive: '30s', think: false,
          messages: [{ role: 'system', content: 'Resumes reuniones, llamadas y videos en español, en viñetas claras y útiles.' }, { role: 'user', content: prompt }],
          options: { temperature: 0.2, num_ctx: 4096, num_predict: 220, num_thread: parseInt(c.ollamaThreads, 10) || undefined }
        })
      });
      const j = await r.json();
      const out = ((j && j.message && j.message.content) || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      if (out) cb(out, '');
      else cb('', (j && j.error) ? ('Ollama: ' + String(j.error).slice(0, 120)) : 'El modelo no devolvió resumen.');
    } catch (e) { cb('', 'No pude generar el resumen (¿Ollama activo?).'); }
  }

  return { transcribeFile, startLive, stopLive, clearLive, summarizeText, isLive: () => !!live, ready };
};
