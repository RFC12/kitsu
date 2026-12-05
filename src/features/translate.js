// Traductor de Kitsu: archivos (Word, Excel, PowerPoint, PDF, imágenes, texto) y capturas,
// conservando el formato original. Todo local: OCR de Windows + IA de Ollama. Sin límites ni nube.
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

// nombre visible -> [nombre que entiende el modelo, sufijo de archivo]
const LANGS = {
  'Español': ['Spanish', 'ES'], 'Inglés': ['English', 'EN'], 'Portugués': ['Portuguese', 'PT'], 'Francés': ['French', 'FR'],
  'Alemán': ['German', 'DE'], 'Italiano': ['Italian', 'IT'], 'Chino': ['Simplified Chinese', 'ZH'], 'Japonés': ['Japanese', 'JA'],
  'Coreano': ['Korean', 'KO'], 'Ruso': ['Russian', 'RU'], 'Árabe': ['Arabic', 'AR'], 'Neerlandés': ['Dutch', 'NL'],
  'Polaco': ['Polish', 'PL'], 'Turco': ['Turkish', 'TR'], 'Hindi': ['Hindi', 'HI'], 'Catalán': ['Catalan', 'CA']
};
const EXT_OK = /\.(docx|docm|pptx|pptm|xlsx|xlsm|pdf|png|jpe?g|webp|bmp|tiff?|gif|txt|md|markdown|srt|vtt|log|rst|adoc|html?|xhtml|epub|odt|ods|odp|odg|csv|tsv|json)$/i;

module.exports = function createTranslate(ctx) {
  // ctx: getConfig, scriptsDir(), send(ch, data), ensureOllama(), notify, say
  let proc = null, queue = [], current = null, seq = 0;

  function pyExe() {
    const c = ctx.getConfig();
    if (c.whisperPython && fs.existsSync(c.whisperPython)) return c.whisperPython;
    return path.join(os.homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe');
  }
  const script = () => path.join(ctx.scriptsDir(), 'translate_doc.py');
  const ready = () => { try { return fs.existsSync(pyExe()) && fs.existsSync(script()); } catch (e) { return false; } };
  const langOf = (name) => LANGS[name] || [String(name || 'English').slice(0, 40), String(name || 'XX').slice(0, 2).toUpperCase()];

  function outPath(file, name, dir) {
    const p = path.parse(file);
    const tag = langOf(name)[1];
    const base = p.name.replace(/ \[[A-Z]{2}\]$/, '');
    let out = path.join(dir || p.dir, base + ' [' + tag + ']' + p.ext);
    for (let i = 2; fs.existsSync(out) && i < 200; i++) out = path.join(dir || p.dir, base + ' [' + tag + '] (' + i + ')' + p.ext);
    return out;
  }

  function add(file, langName, opts) {
    if (!file || !EXT_OK.test(file)) {
      const old = /\.(doc|xls|ppt)$/i.test(file || '');
      ctx.send('tl:job', { id: ++seq, file, name: path.basename(file || ''), state: 'error',
        msg: old ? 'Formato antiguo: ábrelo y guárdalo como .docx / .xlsx / .pptx' : 'Formato no soportado' });
      return null;
    }
    const job = { id: ++seq, file, name: path.basename(file), lang: langName, out: outPath(file, langName, opts && opts.outDir), temp: !!(opts && opts.temp), image: /\.(png|jpe?g|webp|bmp|tiff?|gif)$/i.test(file) };
    queue.push(job);
    ctx.send('tl:job', { id: job.id, file, name: job.name, lang: langName, state: 'queued', msg: 'En cola' });
    pump();
    return job.id;
  }

  async function pump() {
    if (proc || !queue.length) return;
    if (!ready()) {
      const j = queue.shift();
      ctx.send('tl:job', { id: j.id, state: 'error', msg: 'Falta instalar el motor. Ejecuta INSTALAR-TRANSCRIPCION.bat una vez.' }); if (j.onError) j.onError('Falta el motor de traducción: instálalo en Kitsu → Asistente de instalación → «Motor de transcripción y traductor».');
      return pump();
    }
    current = queue.shift();
    const job = current;
    ctx.send('tl:job', { id: job.id, state: 'running', msg: 'Preparando la IA…', pct: 0 });
    let up = true;
    try { if (ctx.ensureOllama) up = await ctx.ensureOllama(); } catch (e) {}
    if (!up) { ctx.send('tl:job', { id: job.id, state: 'error', msg: 'No pude conectar con Ollama (la IA local). Ábrelo e inténtalo de nuevo.' }); current = null; return pump(); }
    if (job.cancelled) { current = null; return pump(); }
    const model = ctx.getConfig().ollamaModel || 'qwen2.5:7b';
    let buf = '', err = '', finished = false;
    const vm = ctx.getConfig().visionModel || (/vl|vision|gemma3|llava/i.test(model) ? model : '');
    proc = spawn(pyExe(), ['-W', 'ignore', script(), job.file, langOf(job.lang)[0], job.out, model], { windowsHide: true, env: { ...process.env, PYTHONIOENCODING: 'utf-8', ...(vm ? { KITSU_VISION_MODEL: vm } : {}), ...(model === ctx.getConfig().mainModel ? { KITSU_KEEP_LOADED: '1', KITSU_KEEP_ALIVE: '30m' } : {}) } });
    proc.stdout.setEncoding('utf8');
    proc.stdout.on('data', (d) => {
      buf += d; let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (line.startsWith('PROG:')) { try { const p = JSON.parse(line.slice(5)); ctx.send('tl:job', { id: job.id, state: 'running', pct: p.total ? Math.round(p.done / p.total * 100) : 5, msg: 'Traduciendo ' + p.done + ' / ' + p.total + ' bloques' }); } catch (e) {} }
        else if (line.startsWith('INFO:')) ctx.send('tl:job', { id: job.id, state: 'running', msg: line.slice(5) });
        else if (line.startsWith('PART:')) { try { const pt = JSON.parse(line.slice(5)); ctx.send('tl:job', { id: job.id, state: 'running', msg: `Listas las páginas 1-${pt.pages} de ${pt.total} (ya puedes abrirlo)`, out: pt.out }); if (job.onPart) job.onPart(pt); } catch (e) {} }
        else if (line.startsWith('DONE:')) { finished = true; let image = ''; if (job.image) { try { image = 'data:image/' + (path.extname(job.out).slice(1).replace('jpg', 'jpeg') || 'png') + ';base64,' + fs.readFileSync(job.out).toString('base64'); } catch (e) {} } ctx.send('tl:job', { id: job.id, state: 'done', pct: 100, out: job.out, image, msg: 'Listo: ' + path.basename(job.out) }); if (job.onDone) { try { job.onDone(job.out); } catch (e) {} } }
        else if (line.startsWith('ERR:')) { finished = true; ctx.send('tl:job', { id: job.id, state: 'error', msg: line.slice(4) }); if (job.onError) job.onError(line.slice(4)); }
        if (job.onProgress && /^(PROG|INFO):/.test(line)) { try { job.onProgress(line); } catch (e) {} }
      }
    });
    proc.stderr.on('data', (d) => { err += d; });
    proc.on('error', () => { proc = null; current = null; ctx.send('tl:job', { id: job.id, state: 'error', msg: 'No pude iniciar el motor de traducción' }); pump(); });
    proc.on('close', () => {
      proc = null; current = null;
      if (job.temp) { try { fs.unlinkSync(job.file); } catch (e) {} }
      if (!finished) {
        const miss = /No module named '?([\w.]+)/.exec(err);
        if (job.onError) job.onError(job.cancelled ? 'Cancelado' : (miss ? 'Falta el componente ' + miss[1] : 'El traductor se detuvo. ' + err.trim().split('\n').pop().slice(0, 160)));
        ctx.send('tl:job', { id: job.id, state: job.cancelled ? 'cancelled' : 'error', msg: job.cancelled ? 'Cancelado' : (miss ? ('Falta el componente "' + miss[1] + '". Ejecuta INSTALAR-TRANSCRIPCION.bat para instalarlo.') : ('El traductor se detuvo. ' + err.trim().split('\n').pop().slice(0, 160))) });
      }
      pump();
    });
  }

  function cancel(id) {
    const q = queue.findIndex((j) => j.id === id);
    if (q >= 0) { queue.splice(q, 1); ctx.send('tl:job', { id, state: 'cancelled', msg: 'Cancelado' }); return; }
    if (current && (id == null || current.id === id)) { current.cancelled = true; if (proc) { try { proc.kill(); } catch (e) {} } }
  }
  function cancelAll() { queue.forEach((j) => ctx.send('tl:job', { id: j.id, state: 'cancelled', msg: 'Cancelado' })); queue = []; cancel(null); }

  // Imagen en memoria (captura o portapapeles): se guarda en Imágenes\Kitsu traducciones y se traduce.
  function addImage(pngBuffer, langName, label, onDone) {
    const dir = path.join(os.homedir(), 'Pictures', 'Kitsu traducciones');
    try { fs.mkdirSync(dir, { recursive: true }); } catch (e) {}
    const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
    const src = path.join(os.tmpdir(), (label || 'captura') + '-' + stamp + '.png');
    fs.writeFileSync(src, pngBuffer);
    const id = add(src, langName, { outDir: dir, temp: true });
    const job = queue.find((j) => j.id === id) || (current && current.id === id ? current : null);
    if (job && onDone) job.onDone = onDone;
    return id;
  }

  // Texto suelto (pegado): directo con Ollama.
  async function text(src, langName) {
    const t = String(src || '').trim();
    if (!t) return;
    ctx.send('tl:text', { busy: true });
    let up = true;
    try { if (ctx.ensureOllama) up = await ctx.ensureOllama(); } catch (e) {}
    if (!up) { ctx.send('tl:text', { error: 'No pude conectar con Ollama (la IA local).' }); return; }
    const c = ctx.getConfig();
    const target = langOf(langName)[0];
    try {
      const parts = [];
      const chunks = t.match(/[\s\S]{1,2600}(?=\n|$)|[\s\S]{1,2600}/g) || [t];
      for (const ch of chunks) {
        const r = await fetch('http://127.0.0.1:11434/api/chat', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: c.ollamaModel || 'qwen2.5:7b', stream: false, keep_alive: '2m', think: false,
            messages: [
              { role: 'system', content: 'You are a professional translator. Translate the user text into ' + target + '. Keep the line breaks, lists and formatting. Keep names, numbers, URLs and code unchanged. Reply with the translation only, no notes.' },
              { role: 'user', content: ch }],
            options: { temperature: 0.1, num_ctx: 4096, num_predict: Math.round(ch.length * 1.3) + 300 }
          })
        });
        const j = await r.json();
        if (j.error) throw new Error(j.error);
        parts.push(((j.message && j.message.content) || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim());
        ctx.send('tl:text', { busy: true, out: parts.join('\n') });
      }
      ctx.send('tl:text', { out: parts.join('\n') });
    } catch (e) { ctx.send('tl:text', { error: 'No pude traducir el texto: ' + String(e.message || e).slice(0, 140) }); }
  }

  /** Traduce un archivo y espera el resultado: resuelve con la ruta del archivo traducido. */
  function translateFile(file, langName, { outDir, onProgress, onPart } = {}) {
    return new Promise((resolve, reject) => {
      if (!ready()) return reject(new Error('Falta el motor de traducción: instálalo en Kitsu → Asistente de instalación → «Motor de transcripción y traductor».'));
      const id = add(file, langName, { outDir });
      if (!id) return reject(new Error('Formato no soportado: ' + path.basename(file || '') + ' (Word, Excel, PowerPoint, PDF, imágenes o texto).'));
      const job = queue.find((j) => j.id === id) || (current && current.id === id ? current : null);
      if (!job) return reject(new Error('No pude poner en cola la traducción.'));
      job.onDone = resolve; job.onError = (m) => reject(new Error(m)); job.onProgress = onProgress; job.onPart = onPart;
    });
  }

  return { add, addImage, translateFile, langOf, text, cancel, cancelAll, ready, langs: () => Object.keys(LANGS), busy: () => !!proc || queue.length > 0, EXT_OK };
};
