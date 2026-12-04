// Archivos del proyecto (conocimiento) y adjuntos: extrae el texto de cualquier documento
// y elige los fragmentos relevantes para cada pregunta. Sin tope de archivos: solo el disco.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFile } = require('child_process');

const IMG = /\.(png|jpe?g|webp|gif|bmp)$/i;
const OFFICE = /\.(docx|docm|xlsx|xlsm|pptx|pptm|odt|ods|odp)$/i;
const TEXTY = /\.(txt|md|markdown|rst|csv|tsv|json|jsonl|ya?ml|toml|ini|cfg|conf|env\.example|xml|html?|css|scss|less|js|mjs|cjs|jsx|ts|tsx|vue|svelte|py|ipynb|rb|php|java|kt|kts|scala|go|rs|c|h|cc|cpp|hpp|cs|fs|vb|swift|m|mm|dart|lua|r|jl|pl|sh|bash|zsh|ps1|psm1|bat|cmd|sql|graphql|proto|gradle|cmake|make|mk|dockerfile|tf|hcl|srt|vtt|log|tex|bib|svg)$/i;

// ---------- Lector ZIP mínimo (para Word/Excel/PowerPoint) ----------
function unzip(buf) {
  const files = {};
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 70000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('No es un archivo ZIP/Office válido');
  const count = buf.readUInt16LE(eocd + 10); let p = buf.readUInt32LE(eocd + 16);
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + elen + clen;
    files[name] = () => {
      const ln = buf.readUInt16LE(off + 26), le = buf.readUInt16LE(off + 28);
      const data = buf.slice(off + 30 + ln + le, off + 30 + ln + le + csize);
      return method === 0 ? data : zlib.inflateRawSync(data);
    };
  }
  return files;
}
const xmlText = (x) => String(x).replace(/<w:tab\/>/g, '\t').replace(/<(w:p|a:p|text:p)[ >][\s\S]*?<\/\1>/g, (m) => m + '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
function officeText(file) {
  const z = unzip(fs.readFileSync(file));
  const ext = path.extname(file).toLowerCase();
  const read = (n) => (z[n] ? z[n]().toString('utf8') : '');
  if (/\.doc[xm]$/.test(ext)) return xmlText(read('word/document.xml')).replace(/\n{3,}/g, '\n\n');
  if (/\.ppt[xm]$/.test(ext)) {
    const slides = Object.keys(z).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => +a.match(/\d+/)[0] - +b.match(/\d+/)[0]);
    return slides.map((s, i) => `--- Diapositiva ${i + 1} ---\n` + xmlText(read(s)).trim()).join('\n\n');
  }
  if (/\.xls[xm]$/.test(ext)) {
    const shared = []; const ss = read('xl/sharedStrings.xml');
    for (const m of ss.matchAll(/<si>([\s\S]*?)<\/si>/g)) shared.push(xmlText(m[1]));
    const sheets = Object.keys(z).filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort();
    const out = [];
    for (const sh of sheets) {
      out.push('--- Hoja ' + sh.match(/\d+/)[0] + ' ---');
      for (const row of read(sh).matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
        const cells = [];
        for (const c of row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const attrs = c[1], inner = c[2] || '';
          const v = (inner.match(/<v>([\s\S]*?)<\/v>/) || [])[1];
          const f = (inner.match(/<f>([\s\S]*?)<\/f>/) || [])[1];
          let val = /t="s"/.test(attrs) ? shared[+v] : /t="inlineStr"/.test(attrs) ? xmlText(inner) : v;
          if (f) val = (val || '') + ' [=' + xmlText(f) + ']';
          cells.push(val == null ? '' : String(val));
        }
        if (cells.some(Boolean)) out.push(cells.join('\t'));
      }
    }
    return out.join('\n');
  }
  return xmlText(read('content.xml'));
}

function pdfText(file, python) {
  return new Promise((resolve) => {
    const code = 'import sys,fitz\nd=fitz.open(sys.argv[1])\nfor i,p in enumerate(d):\n  sys.stdout.write("\\n--- Página %d ---\\n" % (i+1)); sys.stdout.write(p.get_text())';
    const tryPy = (py, next) => execFile(py, ['-c', code, file], { windowsHide: true, timeout: 120000, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }, (err, out) => (out && out.trim() ? resolve(out) : next()));
    const viaNode = () => {   // respaldo sin Python: pdf-parse (va incluido en Kitsu)
      let pp = null; try { pp = require('pdf-parse/lib/pdf-parse.js'); } catch (e) {}
      if (!pp) return resolve('');
      pp(fs.readFileSync(file), { pagerender: (pg) => pg.getTextContent().then((tc) => '\n--- Página ' + pg.pageNumber + ' ---\n' + tc.items.map((i) => i.str + (i.hasEOL ? '\n' : ' ')).join('')) })
        .then((r) => resolve(r.text || '')).catch(() => resolve(''));
    };
    const viaPdftotext = () => execFile('pdftotext', ['-layout', file, '-'], { windowsHide: true, timeout: 120000, maxBuffer: 64 * 1024 * 1024 }, (err, out) => (out && out.trim() ? resolve(out) : viaNode()));
    if (python) tryPy(python, () => tryPy('python', viaPdftotext)); else tryPy('python', viaPdftotext);
  });
}

/** Extrae un archivo → { name, kind, text?, image? (base64), bytes, error? } */
async function extract(file, opts = {}) {
  const name = path.basename(file);
  const st = fs.statSync(file);
  const out = { name, path: file, bytes: st.size, kind: 'texto' };
  try {
    if (IMG.test(name)) { out.kind = 'imagen'; out.image = fs.readFileSync(file).toString('base64'); return out; }
    if (/\.pdf$/i.test(name)) { out.kind = 'pdf'; out.text = await pdfText(file, opts.python); if (!out.text.trim()) out.error = 'No pude leer el PDF (si es escaneado, conviértelo a imagen o instala el motor del traductor de Kitsu).'; return out; }
    if (OFFICE.test(name)) { out.kind = 'office'; out.text = officeText(file); return out; }
    if (/\.(doc|xls|ppt)$/i.test(name)) { out.error = 'Formato antiguo de Office: guárdalo como .docx/.xlsx/.pptx'; return out; }
    const buf = fs.readFileSync(file);
    if (!TEXTY.test(name)) { for (let i = 0; i < Math.min(buf.length, 4000); i++) if (buf[i] === 0) { out.error = 'Archivo binario: no tiene texto legible.'; return out; } }
    out.text = buf.toString('utf8').replace(/^﻿/, '');
    if (/\.ipynb$/i.test(name)) { try { out.text = JSON.parse(out.text).cells.map((c) => (c.cell_type === 'code' ? '```python\n' : '') + [].concat(c.source).join('') + (c.cell_type === 'code' ? '\n```' : '')).join('\n\n'); } catch (e) {} }
    out.kind = 'texto';
  } catch (e) { out.error = e.message; }
  return out;
}

// ---------- Recuperación: trocea y puntúa fragmentos por relevancia (BM25 simple) ----------
const STOP = new Set('de la el en y a los las del que se un una por con para es al lo como su sus mas más o pero sus le ya the of and to in is it for on with as be this that are by an or from at was'.split(' '));
const words = (t) => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').match(/[a-z0-9_]{2,}/g) || [];
function chunk(doc, size = 1400) {
  const parts = []; const t = String(doc.text || '');
  for (let i = 0; i < t.length; i += size - 150) parts.push({ doc: doc.name, text: t.slice(i, i + size), pos: i });
  return parts;
}
function select(docs, query, budgetChars) {
  const total = docs.reduce((n, d) => n + (d.text ? d.text.length : 0), 0);
  if (total <= budgetChars) return docs.filter((d) => d.text).map((d) => ({ doc: d.name, text: d.text }));   // todo cabe: lo mando entero
  const chunks = docs.flatMap((d) => (d.text ? chunk(d) : []));
  const q = words(query).filter((w) => !STOP.has(w));
  const N = chunks.length; const df = new Map();
  const toks = chunks.map((c) => { const w = words(c.text); new Set(w).forEach((x) => df.set(x, (df.get(x) || 0) + 1)); return w; });
  const avg = toks.reduce((n, w) => n + w.length, 0) / Math.max(1, N);
  const scored = chunks.map((c, i) => {
    const tf = new Map(); for (const w of toks[i]) tf.set(w, (tf.get(w) || 0) + 1);
    let s = 0;
    for (const w of q) { const f = tf.get(w) || 0; if (!f) continue; const idf = Math.log(1 + (N - (df.get(w) || 0) + 0.5) / ((df.get(w) || 0) + 0.5)); s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * toks[i].length / avg)); }
    if (c.pos === 0) s += 0.15;   // el inicio de cada documento suele dar contexto
    return { ...c, s };
  }).sort((a, b) => b.s - a.s);
  const picked = []; let used = 0;
  for (const c of scored) { if (used + c.text.length > budgetChars) continue; picked.push(c); used += c.text.length; if (used > budgetChars * 0.95) break; }
  return picked.sort((a, b) => (a.doc === b.doc ? a.pos - b.pos : a.doc.localeCompare(b.doc))).map((c) => ({ doc: c.doc, text: c.text }));
}

module.exports = { extract, select, unzip, officeText, IMG };
