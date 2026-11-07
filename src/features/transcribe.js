// Transcripción de Kitsu: archivos (cualquier formato) + audio EN VIVO del PC (loopback),
// con resumen dinámico de temas usando el cerebro local (Ollama).
// Motor: faster-whisper (GPU/CUDA con caída a CPU), vía un entorno Python aislado.
const { execFile, spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

module.exports = function createTranscribe(ctx) {
  // ctx: getConfig, scriptsDir(), send(channel,data), notify, sendFox
  let live = null, liveBuf = [], sumTimer = null;

  function pyExe() {
    const c = ctx.getConfig();
    if (c.whisperPython && fs.existsSync(c.whisperPython)) return c.whisperPython;
    return path.join(os.homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe');
  }
  const script = (name) => path.join(ctx.scriptsDir(), name);
  const ready = () => { try { return fs.existsSync(pyExe()) && fs.existsSync(script('transcribe.py')); } catch { return false; } };
  const model = () => ctx.getConfig().whisperModel || 'small';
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
    live = spawn(pyExe(), [script('live_transcribe.py'), model(), lang(), '5'], { windowsHide: true });
    let buf = '';
    live.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); onLiveLine(l); } });
    live.on('close', () => { live = null; clearInterval(sumTimer); ctx.send('tr:status', { live: false }); });
    live.on('error', () => { live = null; ctx.send('tr:status', { error: 'spawn' }); });
    clearInterval(sumTimer);
    sumTimer = setInterval(() => { if (liveBuf.length) doLiveSummary(); }, 12000);  // resumen dinámico cada 12 s
  }
  function onLiveLine(line) {
    if (line.startsWith('READY:')) { ctx.send('tr:status', { live: true, msg: '🎙️ Escuchando: ' + line.slice(6) }); ctx.sendFox('Estoy escuchando el audio de tu PC y lo voy transcribiendo 🎧'); }
    else if (line.startsWith('INFO:')) ctx.send('tr:status', { info: line.slice(5) });
    else if (line.startsWith('PARTIAL:')) { try { const s = JSON.parse(line.slice(8)); ctx.send('tr:live-partial', { t: s.t || '' }); } catch {} }
    else if (line.startsWith('SEG:')) { try { const s = JSON.parse(line.slice(4)); if (s.t) { liveBuf.push(s.t); ctx.send('tr:live-seg', { t: s.t }); } } catch {} }
    else if (line.startsWith('ERR:')) ctx.send('tr:status', { error: line.slice(4) });
  }
  function stopLive() {
    clearInterval(sumTimer); sumTimer = null;
    if (live) { try { live.kill(); } catch {} live = null; }
    if (liveBuf.length) doLiveSummary();
    ctx.send('tr:status', { live: false, msg: 'Captura detenida' });
  }
  function doLiveSummary() { summarize(liveBuf.join(' ').slice(-6000), (topics) => { if (topics) ctx.send('tr:summary', { topics }); }); }

  // ---------- Resumen de temas con Ollama ----------
  async function summarize(text, cb) {
    if (!text || text.replace(/\s/g, '').length < 20) { cb(''); return; }
    const c = ctx.getConfig();
    const prompt = 'A partir de esta transcripción (puede estar en curso), dame un resumen DINÁMICO y breve de los TEMAS que se están tratando, en viñetas cortas y claras en español. No inventes nada que no esté en el texto.\n\nTRANSCRIPCIÓN:\n' + text;
    try {
      const r = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: c.ollamaModel || 'qwen3:4b', stream: false, keep_alive: 0, think: false,
          messages: [{ role: 'system', content: 'Resumes reuniones, llamadas y videos en español, en viñetas claras y útiles.' }, { role: 'user', content: prompt }],
          options: { temperature: 0.2, num_ctx: 8192, num_predict: 400 }
        })
      });
      const j = await r.json();
      cb(((j && j.message && j.message.content) || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim());
    } catch { cb(''); }
  }

  return { transcribeFile, startLive, stopLive, isLive: () => !!live, ready };
};
