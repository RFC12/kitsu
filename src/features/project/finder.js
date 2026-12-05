// Encuentra en qué carpeta del PC quiere trabajar el usuario cuando pide algo al agente
// ("optimiza el port de Zelda", "arregla mi app de facturas", "parchea F:\Juegos\X") sin tener carpeta elegida.
// Busca rutas escritas en el texto, bibliotecas de Steam/Epic/GOG, unidades, Documentos/Escritorio/Descargas,
// proyectos de Kitsu y tus repositorios de GitHub ya vinculados. Solo lee nombres de carpetas (rápido, sin abrir archivos).
const fs = require('fs');
const os = require('os');
const path = require('path');

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const STOP = new Set(('optimiza optimizar optimizame arregla arreglar repara reparar parchea parchear soluciona solucionar compila compilar programa programar mejora mejorar haz hazme que funcione corra abra port portea portear mod modea juego juegos app aplicacion aplicaciones programa proyecto repo repositorio codigo carpeta del de la el los las mi mis un una en para por con sin y o a al su sus este esta ese esa lo le me se tu agente favor porfa please the of and to my fix make game rendimiento fps mas muy bien mejor rapido lento va corre funciona error errores falla crash instala instalar ejecuta revisa revisar quiero necesito puedes podrias').split(' '));
const SKIP = /^(\$recycle\.bin|system volume information|windows|winsxs|programdata|recovery|perflogs|msocache|config\.msi|intel|amd|nvidia|drivers|appdata|node_modules|\.git|temp|tmp)$/i;

function tokens(text) {
  const q = []; String(text).replace(/["“«']([^"”»']{3,60})["”»']/g, (_m, s) => { q.push(norm(s)); return ''; });
  const words = norm(text).split(' ').filter((w) => w.length >= 3 && !STOP.has(w) && !/^\d+$/.test(w));
  return { quoted: q, words: [...new Set(words)].slice(0, 8) };
}

function explicitPaths(text) {
  const out = [];
  const re = /([A-Za-z]:[\\/][^\n"'<>|?*]*)/g; let m;
  while ((m = re.exec(String(text)))) {
    let p = m[1].trim().replace(/[.,;:)\]]+$/, '');
    // recorta palabras del final hasta dar con una ruta que exista ("F:\Juegos\Celeste y hazlo rápido")
    for (let i = 0; i < 12 && p.length > 3; i++) {
      try { const st = fs.statSync(p); out.push(st.isDirectory() ? p : path.dirname(p)); break; } catch (e) {}
      const cut = p.lastIndexOf(' '); if (cut < 3) break; p = p.slice(0, cut);
    }
  }
  return [...new Set(out)];
}

function steamLibs() {
  const libs = [];
  for (const base of ['C:\\Program Files (x86)\\Steam', 'C:\\Program Files\\Steam']) {
    try {
      const vdf = fs.readFileSync(path.join(base, 'steamapps', 'libraryfolders.vdf'), 'utf8');
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libs.push(path.join(m[1].replace(/\\\\/g, '\\'), 'steamapps', 'common'));
      libs.push(path.join(base, 'steamapps', 'common'));
    } catch (e) {}
  }
  return [...new Set(libs)];
}

function drives() {
  const out = [];
  if (process.platform !== 'win32') return out;
  for (const l of 'CDEFGHIJ') { const d = l + ':\\'; try { fs.accessSync(d); out.push(d); } catch (e) {} }
  return out;
}

function listDirs(dir) {
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && !SKIP.test(e.name) && !e.name.startsWith('.')).map((e) => path.join(dir, e.name)); } catch (e) { return []; }
}

function score(name, tk) {
  const n = norm(name); if (!n) return 0;
  let s = 0;
  for (const q of tk.quoted) if (q && n.includes(q)) s += 10;
  for (const w of tk.words) {
    if (n.split(' ').includes(w)) s += 4;
    else if (n.replace(/ /g, '').includes(w)) s += 3;
    else if (w.length >= 5 && n.replace(/ /g, '').includes(w.slice(0, -1))) s += 1;   // plural/singular
  }
  return s;
}

/**
 * @returns {Promise<Array<{folder?:string, repo?:string, name:string, where:string, score:number}>>}
 */
async function findFolders(text, { projects = [], repos = [], budgetMs = 2500 } = {}) {
  const t0 = Date.now();
  const res = new Map();
  const add = (c) => { const k = (c.folder || c.repo || '').toLowerCase(); if (!k) return; const prev = res.get(k); if (!prev || prev.score < c.score) res.set(k, c); };
  for (const p of explicitPaths(text)) add({ folder: p, name: path.basename(p) || p, where: 'ruta que escribiste', score: 100 });
  if (res.size) return [...res.values()];   // escribiste la ruta: es esa
  const tk = tokens(text);
  if (!tk.words.length && !tk.quoted.length) return [...res.values()];
  // proyectos de Kitsu con carpeta
  for (const p of projects) if (p.folder) { const s = score(p.name + ' ' + path.basename(p.folder), tk); if (s) add({ folder: p.folder, name: p.name, where: 'proyecto de Kitsu', score: s + 2, projectId: p.id }); }
  // tus repositorios de GitHub (los ya vinculados a tu cuenta)
  for (const r of repos) { const nm = r.nameWithOwner || r.name || ''; const s = score(nm.split('/').pop(), tk); if (s) add({ repo: nm, name: nm, where: 'GitHub' + (r.isPrivate ? ' · privado' : ''), score: s + 1 }); }
  const home = os.homedir();
  const roots = [
    ...steamLibs().map((d) => [d, 'Steam', 1]),
    ['C:\\Program Files\\Epic Games', 'Epic Games', 1], ['C:\\Program Files (x86)\\GOG Galaxy\\Games', 'GOG', 1], ['C:\\GOG Games', 'GOG', 1],
    [path.join(home, 'Documents', 'GitHub'), 'GitHub local', 1], [path.join(home, 'source', 'repos'), 'Visual Studio', 1],
    [path.join(home, 'Desktop'), 'Escritorio', 2], [path.join(home, 'Documents'), 'Documentos', 2], [path.join(home, 'Downloads'), 'Descargas', 2],
    ['C:\\Program Files', 'Program Files', 1], ['C:\\Program Files (x86)', 'Program Files (x86)', 1],
    ...drives().map((d) => [d, 'Unidad ' + d.slice(0, 2), 3])
  ];
  const seen = new Set();
  for (const [root, where, depth] of roots) {
    if (Date.now() - t0 > budgetMs) break;
    let level = [root];
    for (let d = 0; d < depth && level.length; d++) {
      const next = [];
      for (const dir of level) {
        if (Date.now() - t0 > budgetMs) break;
        for (const sub of listDirs(dir)) {
          const k = sub.toLowerCase(); if (seen.has(k)) continue; seen.add(k);
          const s = score(path.basename(sub), tk);
          if (s >= 3) add({ folder: sub, name: path.basename(sub), where, score: s - d * 0.5 });
          if (d + 1 < depth && next.length < 400) next.push(sub);
        }
      }
      level = next;
    }
  }
  return [...res.values()].sort((a, b) => b.score - a.score).slice(0, 6);
}

module.exports = { findFolders, tokens, explicitPaths };
