// Vigilancia de carpetas: ordena por tipo, elimina duplicados a la papelera y
// extrae comprimidos en su propia carpeta. También ordena el Escritorio a petición.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFile } = require('child_process');

const CATEGORIES = {
  'Imágenes': ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic', 'tiff', 'ico'],
  'Documentos': ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'odt', 'ods', 'rtf', 'md', 'epub'],
  'Web': ['html', 'htm', 'mht', 'mhtml', 'url', 'webloc', 'webarchive'],
  'Audio': ['mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'opus'],
  'Vídeos': ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm', 'flv'],
  'Comprimidos': ['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'],
  'Programas': ['exe', 'msi', 'bat', 'appx']
};
const ARCHIVE_EXT = new Set(['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz']);
const TEMP_SUFFIX = /\.(crdownload|part|partial|tmp|download|opdownload)$/i;
// Nombres de categoría propios: nunca los tratamos como "archivos sueltos" al ordenar.
const CAT_NAMES = new Set([...Object.keys(CATEGORIES), 'Otros']);

function categoryOf(ext) {
  ext = ext.replace('.', '').toLowerCase();
  for (const [cat, list] of Object.entries(CATEGORIES)) if (list.includes(ext)) return cat;
  return 'Otros';
}

// Nombre amable del tipo de archivo, para avisar al usuario de forma clara.
const TYPE_NAME = {
  doc: 'documento de Word', docx: 'documento de Word',
  xls: 'hoja de Excel', xlsx: 'hoja de Excel', csv: 'hoja de datos (CSV)',
  ppt: 'presentación de PowerPoint', pptx: 'presentación de PowerPoint',
  pdf: 'PDF', txt: 'texto', rtf: 'documento', odt: 'documento', ods: 'hoja de cálculo', md: 'texto', epub: 'libro',
  png: 'imagen PNG', jpg: 'imagen JPG', jpeg: 'imagen JPG', gif: 'GIF', webp: 'imagen', bmp: 'imagen', svg: 'imagen', heic: 'imagen', tiff: 'imagen', ico: 'icono',
  mp3: 'audio MP3', wav: 'audio', flac: 'audio', m4a: 'audio', aac: 'audio', ogg: 'audio', opus: 'audio',
  mp4: 'vídeo MP4', mkv: 'vídeo', avi: 'vídeo', mov: 'vídeo', wmv: 'vídeo', webm: 'vídeo', flv: 'vídeo',
  zip: 'comprimido ZIP', rar: 'comprimido RAR', '7z': 'comprimido 7-Zip', tar: 'comprimido', gz: 'comprimido', tgz: 'comprimido',
  exe: 'programa', msi: 'instalador', bat: 'script', appx: 'app',
  html: 'página web', htm: 'página web'
};
function typeName(ext) { return TYPE_NAME[ext.replace('.', '').toLowerCase()] || 'archivo'; }

// Subcarpeta por FORMATO dentro de cada categoría (Documentos/PDF, Documentos/Excel, Imágenes/PNG…).
const FORMAT_SUB = {
  pdf: 'PDF', doc: 'Word', docx: 'Word', rtf: 'Word', odt: 'Word',
  xls: 'Excel', xlsx: 'Excel', csv: 'Excel', ods: 'Excel',
  ppt: 'PowerPoint', pptx: 'PowerPoint', odp: 'PowerPoint',
  txt: 'Texto', md: 'Texto', epub: 'Libros'
};
function subFolderName(ext, cat) {
  ext = ext.replace('.', '').toLowerCase();
  if (cat === 'Documentos') return FORMAT_SUB[ext] || 'Otros';
  return ext ? ext.toUpperCase() : 'Otros';   // resto: por extensión (PNG, JPG, MP4, MP3…)
}
// Carpeta destino: base/Categoría/Formato  (o base/Categoría si subByFormat está apagado).
function destDirFor(base, ext, cfg) {
  const cat = categoryOf(ext);
  if (cfg && cfg.subByFormat !== false) return path.join(base, cat, subFolderName(ext, cat));
  return path.join(base, cat);
}

function find7z() {
  const cands = [
    'C:\\Program Files\\7-Zip\\7z.exe',
    'C:\\Program Files (x86)\\7-Zip\\7z.exe',
    'C:\\Program Files\\WinRAR\\WinRAR.exe',
    'C:\\Program Files\\WinRAR\\UnRAR.exe'
  ];
  for (const c of cands) { try { if (fs.existsSync(c)) return c; } catch {} }
  return null;
}

function uniqueDir(dir, base) {
  let dest = path.join(dir, base), i = 1;
  while (fs.existsSync(dest)) dest = path.join(dir, `${base} (${i++})`);
  return dest;
}

// Huella rápida y fiable para detectar archivos idénticos (re-descargas, copias "(1)").
// Tamaño + sha1 del primer y último trozo: rapidísimo incluso en vídeos grandes.
function fingerprint(full, size) {
  try {
    const h = crypto.createHash('sha1');
    h.update(String(size));
    const fd = fs.openSync(full, 'r');
    try {
      const CH = 262144; // 256 KB
      const buf = Buffer.alloc(CH);
      let n = fs.readSync(fd, buf, 0, Math.min(CH, size), 0);
      h.update(buf.slice(0, n));
      if (size > CH) {
        n = fs.readSync(fd, buf, 0, Math.min(CH, size), Math.max(0, size - CH));
        h.update(buf.slice(0, n));
      }
    } finally { fs.closeSync(fd); }
    return h.digest('hex');
  } catch { return null; }
}

module.exports = function createWatcher(ctx) {
  let timer = null;
  let recentsTimer = null;
  const seen = new Map();   // archivo -> { size, ticks }
  const processed = new Set();
  const announced = new Set();    // avisado ya (evita repetir el aviso del mismo archivo)
  const attempts = new Map();     // intentos de mover un archivo en uso (.exe en ejecución, etc.)
  const knownDirs = new Set();   // carpetas ya vistas (para detectar familias nuevas)
  const undoStack = [];     // { from, to } | { trashed: name }

  // Nivel de automatismo elegido por el usuario:
  //  'suave'    = NO mueve nada solo (solo avisa + ⭐ Recientes). Tú ordenas con el botón.
  //  'medio'    = ordena solo ARCHIVOS sueltos por tipo; NO toca tus carpetas.
  //  'agresivo' = ordena archivos Y agrupa carpetas con el mismo nombre (lo de antes).
  function orgMode(cfg) {
    cfg = cfg || ctx.getConfig();
    if (cfg.orgMode) return cfg.orgMode;
    return cfg.organize === false ? 'suave' : 'medio';   // compat con ajustes viejos
  }

  function dir() { return ctx.getConfig().watchDir || ctx.downloadsDir(); }
  // Carpetas vigiladas: Descargas (o la elegida) + Documentos (si está activo).
  function watchDirs() {
    const cfg = ctx.getConfig();
    const list = [cfg.watchDir || ctx.downloadsDir()];
    if (cfg.watchDocuments !== false && ctx.documentsDir) { const d = ctx.documentsDir(); if (d && d.toLowerCase() !== (list[0] || '').toLowerCase()) list.push(d); }
    return list.filter(Boolean);
  }

  function start() {
    stop();
    // marca lo que ya existe como "visto" (por ruta completa) para no mover archivos viejos de golpe
    for (const d of watchDirs()) {
      try {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const full = path.join(d, e.name).toLowerCase();
          processed.add(full);
          if (e.isDirectory()) knownDirs.add(full);
        }
      } catch {}
    }
    timer = setInterval(poll, 4000);
    // "⭐ Recientes" automático: se refresca cada 2 min (y una vez al arrancar) leyendo lo que abres en Windows.
    if (recentsTimer) clearInterval(recentsTimer);
    const refreshRecents = () => { if (ctx.getConfig().recentFolder !== false) for (const d of watchDirs()) buildRecents(d); };
    setTimeout(refreshRecents, 5000);
    recentsTimer = setInterval(refreshRecents, 120000);
  }
  function stop() { if (timer) clearInterval(timer); timer = null; if (recentsTimer) clearInterval(recentsTimer); recentsTimer = null; seen.clear(); }

  function poll() {
    const cfg = ctx.getConfig();
    if (!cfg.watch) return;
    for (const base of watchDirs()) pollDir(base, cfg);
  }
  function pollDir(base, cfg) {
    let entries;
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isDirectory()) {   // ¿carpeta nueva? (p. ej. una versión más de una familia) → reagrupa
        if (reserved(e.name)) continue;   // ignora ⭐ Recientes, Comprimidos y carpetas de categoría
        const dk = path.join(base, e.name).toLowerCase();
        if (!knownDirs.has(dk)) { knownDirs.add(dk); if (orgMode(cfg) === 'agresivo') scheduleFamilies(base); }
        continue;
      }
      if (!e.isFile()) continue;
      const name = e.name;
      const full = path.join(base, name);
      const key = full.toLowerCase();
      if (processed.has(key) || TEMP_SUFFIX.test(name)) continue;
      let st; try { st = fs.statSync(full); } catch { continue; }
      const prev = seen.get(key);
      if (!prev || prev.size !== st.size) { seen.set(key, { size: st.size, ticks: 0 }); continue; }
      prev.ticks++;
      if (prev.ticks < 1) continue;          // esperar un ciclo a que termine de escribirse
      seen.delete(key); processed.add(key);
      handleFile(full, name, cfg, base);
    }
  }

  function handleFile(full, name, cfg, base) {
    const ext = path.extname(name).toLowerCase();
    const isArchive = ARCHIVE_EXT.has(ext);
    const mode = orgMode(cfg);
    if (cfg.announceDownloads !== false) announce(full, name, ext, isArchive, cfg, mode);
    if (cfg.autoExtract && isArchive) { extract(full, name, cfg, base); scheduleRecents(base); return; }
    if (mode !== 'suave') organize(full, name, ext, cfg, base);   // 'medio' y 'agresivo' ordenan archivos sueltos
    if (mode === 'agresivo') scheduleFamilies(base);              // solo 'agresivo' agrupa carpetas
    scheduleRecents(base);
  }

  // Avisa de CUALQUIER descarga terminada, diciendo qué es (Word, Excel, PNG, ZIP…).
  function announce(full, name, ext, isArchive, cfg, mode) {
    const ak = full.toLowerCase();
    if (announced.has(ak)) return;     // ya avisé de este archivo: no repetir aunque se reintente moverlo
    announced.add(ak);
    const t = typeName(ext);
    if (isArchive && cfg.autoExtract) { ctx.sendFox(`📥 Bajaste un ${t}: "${trim(name)}". ¡Lo descomprimo! 📦`); return; }
    const willMove = (mode || orgMode(cfg)) !== 'suave';   // en 'suave' se queda donde está: dejo abrirlo
    ctx.notify('Kitsu — descarga 📥', `Terminó "${trim(name)}" (${t})`, willMove ? undefined : () => ctx.openPath(full));
    ctx.sendFox(`📥 ¡Descargaste ${t}!`);
  }

  // ¿existe ya un archivo idéntico (mismo contenido) en destDir? -> su ruta, si lo hay.
  function findDuplicateIn(destDir, full, size) {
    let items; try { items = fs.readdirSync(destDir, { withFileTypes: true }); } catch { return null; }
    const fp = fingerprint(full, size);
    if (!fp) return null;
    for (const it of items) {
      if (!it.isFile()) continue;
      const p = path.join(destDir, it.name);
      let st; try { st = fs.statSync(p); } catch { continue; }
      if (st.size !== size) continue;               // distinto tamaño = distinto archivo
      if (fingerprint(p, st.size) === fp) return p;  // mismo contenido = duplicado
    }
    return null;
  }

  function organize(full, name, ext, cfg, base) {
    base = base || dir();
    const cat = categoryOf(ext);
    const destDir = destDirFor(base, ext, cfg);
    const label = cfg.subByFormat !== false ? cat + '/' + subFolderName(ext, cat) : cat;
    try {
      fs.mkdirSync(destDir, { recursive: true });
      // Antídoto a "lo repetido": si ya hay uno idéntico, el nuevo va a la papelera.
      if (cfg.dedupe !== false) {
        const dup = findDuplicateIn(destDir, full, safeSize(full));
        if (dup) {
          ctx.trash(full).then((ok) => {
            if (ok) { undoStack.push({ trashed: name }); if (undoStack.length > 40) undoStack.shift(); ctx.sendFox(`"${trim(name)}" ya lo tenía: lo mandé a la papelera 🗑️`); }
            else { fs.renameSync(full, uniqueFile(destDir, name)); }
          }).catch(() => { try { fs.renameSync(full, uniqueFile(destDir, name)); } catch {} });
          return;
        }
      }
      const to = uniqueFile(destDir, name);
      fs.renameSync(full, to);
      undoStack.push({ from: full, to });
      if (undoStack.length > 40) undoStack.shift();
      ctx.sendFox(`Guardé "${trim(name)}" en ${label} 🗂️`);
    } catch (e) {
      // archivo en uso (p. ej. un .exe que acabas de ejecutar): reintenta unas pocas veces y luego lo deja quieto.
      const k = full.toLowerCase();
      const n = (attempts.get(k) || 0) + 1; attempts.set(k, n);
      if (n <= 3) processed.delete(k);   // tras 3 intentos se queda donde está (no movemos un programa en ejecución)
    }
  }

  function safeSize(p) { try { return fs.statSync(p).size; } catch { return -1; } }

  function uniqueFile(destDir, name) {
    let to = path.join(destDir, name);
    const b = path.basename(name, path.extname(name)), x = path.extname(name);
    let i = 1;
    while (fs.existsSync(to)) to = path.join(destDir, `${b} (${i++})${x}`);
    return to;
  }

  // ¿el fallo de extracción es por CONTRASEÑA (archivo protegido o clave incorrecta)?
  function isPwdError(txt) {
    return /wrong password|password is incorrect|incorrect password|is encrypted|enter password|password protected|cannot open encrypted|corrupt file or wrong password/i.test(txt || '');
  }

  function extract(full, name, cfg, rootDir) {
    rootDir = rootDir || dir();
    const ext = path.extname(name).toLowerCase();
    const base = path.basename(name, path.extname(name));
    const dest = uniqueDir(rootDir, base);
    try { fs.mkdirSync(dest, { recursive: true }); } catch { return; }
    ctx.setMood('think');
    ctx.sendFox(`Abriendo "${trim(name)}"… 📦`);

    const finishErr = (err) => {
      ctx.setMood('normal');
      try { fs.rmSync(dest, { recursive: true, force: true }); } catch {}
      const k = full.toLowerCase();
      const n = (attempts.get(k) || 0) + 1; attempts.set(k, n);
      if (n <= 2) processed.delete(k);
      if (n === 1) {
        if (err && err.message === 'need7z') ctx.notify('Kitsu', `Para abrir ${ext.toUpperCase().slice(1)} necesito 7-Zip instalado (es gratis). El archivo lo dejé igual.`);
        else ctx.notify('Kitsu', `No pude abrir "${trim(name)}" 😿`);
      }
    };
    const finishOk = () => {
      ctx.setMood('normal');
      ctx.notify('Kitsu', `¡Listo! Extraje "${trim(name)}" en su carpeta 📂`, () => ctx.openPath(dest));
      if (cfg.trashArchive !== false) {
        ctx.trash(full).then((ok) => { if (ok) ctx.sendFox(`Mandé "${trim(name)}" a la papelera 🗑️`); else keepArchive(full, name, cfg, rootDir); })
          .catch(() => keepArchive(full, name, cfg, rootDir));
      } else { keepArchive(full, name, cfg, rootDir); }
    };

    // 7-Zip/UnRAR: ruta personalizada del usuario si la puso, si no, la autodetectada.
    let seven = null;
    try { if (cfg.sevenZipPath && fs.existsSync(cfg.sevenZipPath)) seven = cfg.sevenZipPath; } catch {}
    if (!seven) seven = find7z();
    // ejecuta 7-Zip/UnRAR con (o sin) contraseña; cb(err, {pwd}) indica si falló por clave.
    function runSeven(password, cb) {
      const isRar = /unrar/i.test(seven);
      // primer intento (password===null): NO preguntar por consola; reintentos: -p<clave>
      const pwdArg = password != null ? '-p' + password : (isRar ? '-p-' : '-p');
      const args = isRar ? ['x', '-y', pwdArg, full, dest + '\\'] : ['x', '-y', pwdArg, '-o' + dest, full];
      const child = execFile(seven, args, { windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout, stderr) => {
        if (!err) return cb(null);
        cb(err, { pwd: isPwdError((stderr || '') + '\n' + (stdout || '') + '\n' + (err.message || '')) });
      });
      try { child.stdin.end(); } catch {}   // cierra stdin: nunca se queda esperando la clave por consola
    }

    let pwdTries = 0;
    function trySeven(password) {
      runSeven(password, (err, info) => {
        if (!err) return finishOk();
        if (info && info.pwd && ctx.askPassword && pwdTries < 5) {
          pwdTries++;
          ctx.setMood('normal');
          ctx.askPassword(name, { retry: pwdTries > 1 }, (pwd) => {
            if (pwd == null || pwd === '') {   // el usuario canceló
              try { fs.rmSync(dest, { recursive: true, force: true }); } catch {}
              processed.add(full.toLowerCase());   // no reintentar solo
              ctx.setMood('normal');
              ctx.sendFox(`Dejé "${trim(name)}" sin abrir (está protegido con contraseña) 🔒`);
              return;
            }
            try { for (const f of fs.readdirSync(dest)) fs.rmSync(path.join(dest, f), { recursive: true, force: true }); } catch {}
            ctx.setMood('think');
            trySeven(pwd);   // reintenta con la clave escrita
          });
          return;
        }
        finishErr(err);
      });
    }

    const q = (s) => "'" + s.replace(/'/g, "''") + "'";
    if (ext === '.rar' || ext === '.7z') {
      if (!seven) return finishErr(new Error('need7z'));
      trySeven(null);
    } else if (ext === '.zip') {
      // zip normal con Expand-Archive; si falla y hay 7-Zip, lo intentamos con él (soporta zip con contraseña)
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        `Expand-Archive -LiteralPath ${q(full)} -DestinationPath ${q(dest)} -Force`], { windowsHide: true }, (e) => {
        if (!e) return finishOk();
        if (seven) { try { for (const f of fs.readdirSync(dest)) fs.rmSync(path.join(dest, f), { recursive: true, force: true }); } catch {} return trySeven(null); }
        finishErr(e);
      });
    } else {
      execFile('tar', ['-xf', full, '-C', dest], { windowsHide: true }, (e) =>
        e ? execFile('powershell.exe', ['-NoProfile', '-Command', `tar -xf ${q(full)} -C ${q(dest)}`], { windowsHide: true }, (e2) => e2 ? finishErr(e2) : finishOk()) : finishOk());
    }
  }

  // Si no se pudo mandar a la papelera, al menos lo guardamos en Comprimidos (comportamiento antiguo).
  function keepArchive(full, name, cfg, rootDir) {
    if (!cfg.organize) return;
    try {
      const cDir = path.join(rootDir || dir(), 'Comprimidos'); fs.mkdirSync(cDir, { recursive: true });
      fs.renameSync(full, uniqueFile(cDir, name));
    } catch {}
  }

  // ---- Barrido manual de una carpeta entera (Descargas o Escritorio) ----
  // Mueve archivos sueltos a subcarpetas por tipo y manda duplicados a la papelera.
  // keepShortcuts=true deja accesos directos y .url donde están (p. ej. iconos de juegos del Escritorio).
  function sweep(baseDir, opts, cb) {
    opts = opts || {};
    const cfg = ctx.getConfig();
    let entries;
    try { entries = fs.readdirSync(baseDir, { withFileTypes: true }); } catch { return cb && cb({ moved: 0, dups: 0, error: true }); }
    const files = entries.filter((e) => e.isFile()).map((e) => e.name)
      .filter((n) => !TEMP_SUFFIX.test(n) && !n.startsWith('.') && n.toLowerCase() !== 'desktop.ini');
    let moved = 0, dups = 0, idx = 0;
    const trashTasks = [];

    const step = () => {
      if (idx >= files.length) { Promise.all(trashTasks).then(() => cb && cb({ moved, dups })); return; }
      const name = files[idx++];
      const ext = path.extname(name).toLowerCase();
      // Accesos directos: no los tocamos si así se pidió (iconos de juegos, apps).
      if (opts.keepShortcuts && (ext === '.lnk' || ext === '.url')) return step();
      const full = path.join(baseDir, name);
      let st; try { st = fs.statSync(full); } catch { return step(); }
      const destDir = destDirFor(baseDir, ext, cfg);   // base/Categoría/Formato
      try {
        fs.mkdirSync(destDir, { recursive: true });
        if (opts.dedupe !== false) {
          const dup = findDuplicateIn(destDir, full, st.size);
          if (dup) { dups++; trashTasks.push(ctx.trash(full).catch(() => {})); return step(); }
        }
        const to = uniqueFile(destDir, name);
        fs.renameSync(full, to);
        undoStack.push({ from: full, to });
        moved++;
      } catch {}
      step();
    };
    step();
  }

  // Migra carpetas de categoría PLANAS (p. ej. "Documentos" lleno de PDF+Excel mezclados)
  // a subcarpetas por formato (Documentos/PDF, Documentos/Excel…). Solo mueve archivos SUELTOS.
  function resweepCategories(base, cfg) {
    if (cfg.subByFormat === false) return;
    for (const cat of [...Object.keys(CATEGORIES), 'Otros']) {
      const catDir = path.join(base, cat);
      let items; try { items = fs.readdirSync(catDir, { withFileTypes: true }); } catch { continue; }
      for (const it of items) {
        if (!it.isFile()) continue;
        const name = it.name;
        if (TEMP_SUFFIX.test(name) || name.startsWith('.') || name.toLowerCase() === 'desktop.ini') continue;
        const ext = path.extname(name).toLowerCase();
        const destDir = path.join(catDir, subFolderName(ext, cat));
        if (destDir.toLowerCase() === catDir.toLowerCase()) continue;
        const full = path.join(catDir, name);
        try {
          fs.mkdirSync(destDir, { recursive: true });
          if (cfg.dedupe !== false) { const st = fs.statSync(full); const dup = findDuplicateIn(destDir, full, st.size); if (dup) { ctx.trash(full).catch(() => {}); continue; } }
          fs.renameSync(full, uniqueFile(destDir, name));
        } catch {}
      }
    }
  }

  // ---- "⭐ Recientes": lo que DE VERDAD has abierto/usado, el último primero ----
  // Fuente real: la carpeta "Reciente" de Windows (AppData\…\Microsoft\Windows\Recent),
  // que Windows actualiza sola cada vez que abres un documento. Así detecta uso real,
  // no la fecha en que un .zip dejó caer sus archivos.
  // Se descartan tripas de programas (.dll, .pak, .bin, instaladores…).
  const RECENT_SKIP = new Set(['exe', 'msi', 'dll', 'pak', 'bin', 'dat', 'yml', 'yaml', 'json', 'ini', 'lnk', 'url',
    'tmp', 'temp', 'log', 'sys', 'manifest', 'cat', 'mui', 'nls', 'blockmap', 'node', 'map', 'lock', 'db', 'pdb', 'etl']);
  function recentOk(docName) {
    const e = path.extname(docName).replace('.', '').toLowerCase();
    if (!e) return false;                 // carpetas o sin extensión: no son "documentos que usas"
    return !RECENT_SKIP.has(e);
  }
  function recentSourceDir() {
    if (ctx.recentDir) { const d = ctx.recentDir(); if (d) return d; }   // override para pruebas
    return path.join(os.homedir(), 'AppData', 'Roaming', 'Microsoft', 'Windows', 'Recent');
  }

  // Resuelve cada .lnk de la carpeta Reciente a su ARCHIVO real (vía PowerShell, una sola llamada).
  // En pruebas se puede inyectar ctx.recentList(src, cb).
  function listRecentTargets(src, cb) {
    if (ctx.recentList) return ctx.recentList(src, cb);
    if (process.platform !== 'win32') return cb([]);
    const q = src.replace(/'/g, "''");
    const ps = "$ErrorActionPreference='SilentlyContinue';$w=New-Object -ComObject WScript.Shell;"
      + "Get-ChildItem -LiteralPath '" + q + "' -Filter *.lnk | ForEach-Object { $t=$w.CreateShortcut($_.FullName).TargetPath; if($t){ [Console]::Out.WriteLine($_.Name + '|KZ|' + $t) } }";
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, maxBuffer: 2 * 1024 * 1024 }, (err, stdout) => {
      if (err || !stdout) return cb([]);
      const out = [];
      for (const line of stdout.split(/\r?\n/)) { const i = line.indexOf('|KZ|'); if (i < 0) continue; const name = line.slice(0, i); const target = line.slice(i + 4).trim(); if (name && target) out.push({ name, target }); }
      cb(out);
    });
  }

  const recentTimers = new Map();
  function scheduleRecents(base) {
    if (ctx.getConfig().recentFolder === false) return;
    clearTimeout(recentTimers.get(base));
    recentTimers.set(base, setTimeout(() => buildRecents(base), 6000));   // debounce
  }
  // "⭐ Recientes" = tus últimos archivos QUE SIGUEN EXISTIENDO, con accesos nuevos que funcionan.
  // Se resuelve el destino real de cada acceso y se DESCARTA todo lo eliminado/movido.
  function buildRecents(base) {
    try {
      const cfg = ctx.getConfig();
      if (cfg.recentFolder === false || !ctx.makeShortcut) return;
      const src = recentSourceDir();
      listRecentTargets(src, (entries) => {
        try {
          const found = [];
          for (const e of entries) {
            const target = e.target;
            if (!recentOk(path.basename(target))) continue;     // fuera tripas de programas
            let st; try { st = fs.statSync(target); } catch { continue; }   // DESCARTA eliminados/movidos
            if (!st.isFile()) continue;
            let m = st.mtimeMs; try { m = fs.statSync(path.join(src, e.name)).mtimeMs; } catch {}  // cuándo lo abriste
            found.push({ target, docName: path.basename(target), m });
          }
          const recDir = path.join(base, '⭐ Recientes');
          if (!found.length) { try { fs.rmSync(recDir, { recursive: true, force: true }); } catch {} return; }
          // sin duplicados (mismo archivo abierto varias veces)
          const seenT = new Set(); const uniq = [];
          found.sort((a, b) => b.m - a.m);
          for (const f of found) { const k = f.target.toLowerCase(); if (seenT.has(k)) continue; seenT.add(k); uniq.push(f); }
          const top = uniq.slice(0, 15);
          try { fs.rmSync(recDir, { recursive: true, force: true }); } catch {}
          fs.mkdirSync(recDir, { recursive: true });
          // acceso NUEVO que apunta al archivo real actual (nunca roto)
          top.forEach((f, i) => { const dest = path.join(recDir, String(i + 1).padStart(2, '0') + ' · ' + f.docName + '.lnk'); try { ctx.makeShortcut(dest, f.target); } catch {} });
        } catch {}
      });
    } catch {}
  }

  const ALL_CATS = [...Object.keys(CATEGORIES), 'Otros'];

  // ---- Agrupar "familias" por nombre: Kitsu-v4.x, actualizacion-vNN-…, informe (1)/(2)… ----
  // Detecta items (carpetas y archivos) cuyo nombre comparte la misma raíz y solo cambia
  // la versión/número/copia, y los mete todos en una carpeta general con ese nombre base.
  const RESERVED = new Set([...CAT_NAMES, '⭐ Recientes', 'Comprimidos']);
  const CAT_LOWER = new Set([...CAT_NAMES].map((s) => s.toLowerCase()));

  // ¿es un "token de variante"? versión (v4, v4.18.1, v31b), número o fragmento de fecha, copia "(1)".
  function isVariant(tok) {
    return /^v\d+[a-z]?([.\-_]\d+[a-z]?)*$/i.test(tok) || /^\d+([.\-_]\d+)*$/.test(tok);
  }
  // Texto original hasta el inicio del token 'cut' (conserva mayúsculas del usuario).
  function leadingText(s, toks, cut) {
    let pos = 0;
    for (let i = 0; i < cut; i++) { const at = s.indexOf(toks[i], pos); if (at < 0) break; pos = at + toks[i].length; }
    return s.slice(0, pos);
  }
  // Clave de familia de un nombre. null = no agrupable.
  function familyOf(name, isDir) {
    const baseName = isDir ? name : name.slice(0, name.length - path.extname(name).length);
    const toks = baseName.match(/[^\s._()\-]+/g);
    if (!toks || !toks.length) return null;
    let cut = -1;
    for (let i = 0; i < toks.length; i++) { if (isVariant(toks[i])) { cut = i; break; } }
    if (cut === 0) return null;                       // empieza por versión/número → no agrupar
    let label = cut > 0 ? leadingText(baseName, toks, cut) : baseName;
    label = label.replace(/[\s._\-]+$/, '').trim();
    if (label.length < 2) return null;
    return { key: label.toLowerCase().replace(/\s+/g, ' '), label };
  }

  function reserved(name) {
    return RESERVED.has(name) || name.startsWith('.') || name.toLowerCase() === 'desktop.ini' || TEMP_SUFFIX.test(name);
  }

  // Agrupa dentro de UNA carpeta. includeDirs: también agrupa subcarpetas (en la raíz, sí; dentro de formatos, no).
  function clusterDir(targetDir, cfg, includeDirs, min) {
    let entries; try { entries = fs.readdirSync(targetDir, { withFileTypes: true }); } catch { return { folders: 0, moved: 0 }; }
    const groups = new Map();
    for (const e of entries) {
      const name = e.name;
      if (reserved(name)) continue;
      const isDir = e.isDirectory();
      if (isDir && !includeDirs) continue;
      if (!isDir && !e.isFile()) continue;
      if (!isDir) { const x = path.extname(name).toLowerCase(); if (x === '.lnk' || x === '.url') continue; }
      const fam = familyOf(name, isDir);
      if (!fam || CAT_LOWER.has(fam.key)) continue;
      let g = groups.get(fam.key);
      if (!g) { g = { label: fam.label, items: [] }; groups.set(fam.key, g); }
      g.items.push({ full: path.join(targetDir, name), name, isDir });
    }
    let folders = 0, moved = 0;
    for (const g of groups.values()) {
      const container = path.join(targetDir, g.label);
      let containerExists = false; try { containerExists = fs.statSync(container).isDirectory(); } catch {}
      // items reales = los que NO son la propia carpeta contenedora (una familia ya creada se cuenta a sí misma)
      const real = g.items.filter((it) => path.resolve(it.full) !== path.resolve(container));
      // si la carpeta de la familia YA existe, basta 1 nuevo para meterlo; si no, hacen falta 'min'
      if (real.length < (containerExists ? 1 : min)) continue;
      try { fs.mkdirSync(container, { recursive: true }); } catch { continue; }
      let movedHere = 0;
      for (const it of real) {
        try {
          const to = it.isDir ? uniqueDir(container, it.name) : uniqueFile(container, it.name);
          fs.renameSync(it.full, to);
          undoStack.push({ from: it.full, to });
          if (undoStack.length > 40) undoStack.shift();
          movedHere++;
        } catch {}
      }
      if (movedHere) { folders++; moved += movedHere; }
    }
    return { folders, moved };
  }

  // Agrupa familias en la raíz (carpetas + archivos) y dentro de las subcarpetas de formato (archivos repetidos por nombre).
  function groupFamilies(base, cfg) {
    cfg = cfg || ctx.getConfig();
    if (cfg.groupFamilies === false) return { folders: 0, moved: 0 };
    const min = Math.max(2, cfg.familyMin || 3);
    const res = clusterDir(base, cfg, true, min);
    for (const cat of ALL_CATS) {
      const catDir = path.join(base, cat);
      let subs; try { subs = fs.readdirSync(catDir, { withFileTypes: true }); } catch { continue; }
      for (const s of subs) {
        if (!s.isDirectory()) continue;
        const r = clusterDir(path.join(catDir, s.name), cfg, false, min);
        res.folders += r.folders; res.moved += r.moved;
      }
    }
    if (res.folders) ctx.sendFox(`Junté ${res.moved} elemento(s) repetidos en ${res.folders} carpeta(s) por nombre 🧩`);
    return res;
  }

  const familyTimers = new Map();
  function scheduleFamilies(base) {
    if (orgMode() !== 'agresivo') return;   // agrupar carpetas solo en modo agresivo
    clearTimeout(familyTimers.get(base));
    familyTimers.set(base, setTimeout(() => { groupFamilies(base, ctx.getConfig()); buildRecents(base); }, 8000));
  }

  function organizeNow(cb) {
    const cfg = ctx.getConfig();
    ctx.sendFox('Ordenando tus descargas… 🗂️');
    sweep(dir(), { dedupe: cfg.dedupe !== false, keepShortcuts: false }, (r) => {
      resweepCategories(dir(), cfg);
      const fam = orgMode(cfg) === 'agresivo' ? groupFamilies(dir(), cfg) : { folders: 0 };
      if (ctx.prettyFolders) ctx.prettyFolders(dir(), ALL_CATS);
      buildRecents(dir());
      ctx.notify('Kitsu — orden', r.error ? 'No pude leer la carpeta 😿'
        : `Ordené ${r.moved} archivo(s) por formato` + (r.dups ? ` y mandé ${r.dups} repetido(s) a la papelera 🗑️` : '')
          + (fam.folders ? `. Agrupé repetidos en ${fam.folders} carpeta(s) 🧩` : ' ✨'));
      cb && cb(r);
    });
  }

  function organizeDesktop(cb) {
    const cfg = ctx.getConfig();
    const d = ctx.desktopDir && ctx.desktopDir();
    if (!d) { ctx.sendFox('No encuentro tu Escritorio 😿'); return cb && cb({ error: true }); }
    ctx.sendFox('Ordenando el Escritorio… 🧹');
    // En el Escritorio, por seguridad, conservamos los accesos directos (iconos de juegos/apps).
    sweep(d, { dedupe: cfg.dedupe !== false, keepShortcuts: true }, (r) => {
      if (ctx.prettyFolders) ctx.prettyFolders(d, ALL_CATS);   // iconos de color: escritorio con estilo
      ctx.notify('Kitsu — Escritorio', r.error ? 'No pude leer el Escritorio 😿'
        : `Dejé tus accesos directos y ordené ${r.moved} archivo(s)` + (r.dups ? `, ${r.dups} repetido(s) a la papelera 🗑️` : '') + '. Carpetas con icono de color ✨ (pulsa F5 si no cambian al instante).');
      cb && cb(r);
    });
  }

  function organizeDocuments(cb) {
    const cfg = ctx.getConfig();
    const d = ctx.documentsDir && ctx.documentsDir();
    if (!d) { ctx.sendFox('No encuentro tu carpeta de Documentos 😿'); return cb && cb({ error: true }); }
    ctx.sendFox('Ordenando tus Documentos… 📑');
    // Solo archivos SUELTOS en la raíz de Documentos; las subcarpetas no se tocan.
    sweep(d, { dedupe: cfg.dedupe !== false, keepShortcuts: true }, (r) => {
      resweepCategories(d, cfg);
      const fam = orgMode(cfg) === 'agresivo' ? groupFamilies(d, cfg) : { folders: 0 };
      if (ctx.prettyFolders) ctx.prettyFolders(d, ALL_CATS);
      buildRecents(d);
      ctx.notify('Kitsu — Documentos', r.error ? 'No pude leer Documentos 😿'
        : `Ordené ${r.moved} archivo(s) sueltos por formato` + (r.dups ? ` y mandé ${r.dups} repetido(s) a la papelera 🗑️` : '')
          + (fam.folders ? `. Agrupé repetidos en ${fam.folders} carpeta(s) 🧩` : ' ✨') + ' (Tus subcarpetas no las toqué.)');
      cb && cb(r);
    });
  }

  function undoLast() {
    const m = undoStack.pop();
    if (!m) { ctx.sendFox('No hay nada que deshacer 🍃'); return; }
    if (m.trashed) { ctx.sendFox('Eso fue a la papelera; recupéralo desde la Papelera de reciclaje ♻️'); return; }
    try { fs.renameSync(m.to, m.from); processed.delete(m.from.toLowerCase()); ctx.sendFox('Lo devolví a su sitio ↩️'); }
    catch { ctx.sendFox('No pude deshacerlo 😿'); }
  }

  // extraer un comprimido concreto (cuando lo sueltas sobre el zorro)
  function extractExternal(full) {
    try { extract(full, path.basename(full), ctx.getConfig()); }
    catch { ctx.notify('Kitsu', 'No pude abrir ese comprimido 😿'); }
  }

  // Agrupado manual de familias (sin reordenar por formato): útil para carpetas llenas de versiones.
  function organizeFamilies(cb) {
    const cfg = ctx.getConfig();
    ctx.sendFox('Buscando nombres repetidos… 🧩');
    let total = { folders: 0, moved: 0 };
    for (const d of watchDirs()) { const r = groupFamilies(d, cfg); total.folders += r.folders; total.moved += r.moved; buildRecents(d); }
    ctx.notify('Kitsu — agrupar', total.folders
      ? `Junté ${total.moved} elemento(s) repetidos en ${total.folders} carpeta(s) por nombre 🧩`
      : 'No encontré familias de nombres repetidos 🍃');
    cb && cb(total);
  }

  // Lista de archivos recientes (el último usado primero) para "Kitsu, ¿qué descargué?".
  function recentNames(cb, limit) {
    limit = limit || 8;
    const src = recentSourceDir();
    listRecentTargets(src, (entries) => {
      const found = [];
      for (const e of entries) {
        const target = e.target;
        if (!recentOk(path.basename(target))) continue;
        let st; try { st = fs.statSync(target); } catch { continue; }
        if (!st.isFile()) continue;
        let m = st.mtimeMs; try { m = fs.statSync(path.join(src, e.name)).mtimeMs; } catch {}
        found.push({ name: path.basename(target), m });
      }
      const seen = new Set(); const uniq = [];
      found.sort((a, b) => b.m - a.m);
      for (const f of found) { const k = f.name.toLowerCase(); if (seen.has(k)) continue; seen.add(k); uniq.push(f); }
      cb(uniq.slice(0, limit).map((f) => f.name));
    });
  }

  const trim = (s) => s.length > 28 ? s.slice(0, 26) + '…' : s;
  return { start, stop, undoLast, categoryOf, extractExternal, organizeNow, organizeDesktop, organizeDocuments, organizeFamilies, groupFamilies, recentNames };
};
