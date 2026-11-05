// DesktopScanService — lee el Escritorio del usuario y el Público (solo metadatos, no contenido).
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const SHORTCUT_EXT = new Set(['.lnk', '.url', '.appref-ms', '.website']);

function desktopRoots(userDesktop) {
  const roots = [];
  if (userDesktop) roots.push({ dir: userDesktop, source: 'user' });
  const pub = process.env.PUBLIC ? path.join(process.env.PUBLIC, 'Desktop') : null;
  if (pub && pub.toLowerCase() !== (userDesktop || '').toLowerCase()) roots.push({ dir: pub, source: 'public' });
  return roots.filter((r) => { try { return fs.existsSync(r.dir); } catch { return false; } });
}

// Identidad ESTABLE por ruta canónica (+ fuente). Evita depender solo del nombre visible.
function idFor(canonical) {
  let h = 0; const s = canonical.toLowerCase();
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return 'd' + (h >>> 0).toString(36);
}

function scan(userDesktop) {
  const items = [];
  const seenId = new Set();
  const seenCanon = new Set();
  for (const root of desktopRoots(userDesktop)) {
    let entries;
    try { entries = fs.readdirSync(root.dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      const name = e.name;
      if (name === 'desktop.ini' || name.startsWith('$') || name.toLowerCase() === 'thumbs.db') continue;
      const full = path.join(root.dir, name);
      const canon = path.normalize(full);
      const canonKey = canon.toLowerCase();
      if (seenCanon.has(canonKey)) continue; seenCanon.add(canonKey);
      let st; try { st = fs.statSync(full); } catch { continue; }
      const isFolder = st.isDirectory();
      const ext = isFolder ? '' : path.extname(name).toLowerCase();
      const isShortcut = SHORTCUT_EXT.has(ext);
      const id = idFor(canon);
      if (seenId.has(id)) continue; seenId.add(id);
      items.push({
        id,
        displayName: isFolder ? name : name.slice(0, name.length - ext.length) || name,
        fileName: name,
        path: full,
        canonicalPath: canon,
        source: root.source,
        itemType: isFolder ? 'folder' : (isShortcut ? 'shortcut' : 'file'),
        extension: ext,
        isShortcut,
        isFolder,
        target: '',           // se rellena con resolveShortcuts (solo Windows)
        size: isFolder ? 0 : st.size,
        mtimeMs: st.mtimeMs
      });
    }
  }
  return items;
}

// Resuelve el TargetPath de los .lnk en UNA sola llamada a PowerShell. Cachea por ruta+mtime. Nunca lanza.
const targetCache = new Map();  // path -> { mtime, target }
function resolveShortcuts(items, cb) {
  cb = cb || (() => {});
  const lnks = items.filter((i) => i.extension === '.lnk');
  if (!lnks.length || process.platform !== 'win32') return cb(items);
  const need = [];
  for (const it of lnks) {
    const c = targetCache.get(it.path);
    if (c && c.mtime === it.mtimeMs) { it.target = c.target; it.iconLocation = c.iconLocation || ''; }
    else need.push(it);
  }
  if (!need.length) return cb(items);
  const list = need.map((i) => i.path.replace(/'/g, "''")).map((p) => "'" + p + "'").join(',');
  // Devuelve  ruta|TargetPath|IconLocation  por cada acceso directo.
  const ps = `$ErrorActionPreference='SilentlyContinue';$ws=New-Object -ComObject WScript.Shell;@(${list})|%{try{$s=$ws.CreateShortcut($_);"$($_)|$($s.TargetPath)|$($s.IconLocation)"}catch{"$($_)||"}}`;
  try {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', ps],
      { windowsHide: true, timeout: 10000 }, (err, out) => {
        if (!err && out) {
          for (const line of String(out).split(/\r?\n/)) {
            const parts = line.split('|'); if (parts.length < 2) continue;
            const p = parts[0], t = (parts[1] || '').trim(), iconLoc = (parts[2] || '').trim();
            const it = need.find((x) => x.path.toLowerCase() === p.toLowerCase());
            if (it) { it.target = t; it.iconLocation = iconLoc; targetCache.set(it.path, { mtime: it.mtimeMs, target: t, iconLocation: iconLoc }); }
          }
        }
        cb(items);
      });
  } catch { cb(items); }
}

module.exports = { scan, desktopRoots, resolveShortcuts, SHORTCUT_EXT };
