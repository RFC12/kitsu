// Gestor de almacenamiento de Kitsu: qué ocupa más espacio, archivos pesados, basura y duplicados.
// Escanea en un hilo aparte (no congela Kitsu). Borrar va a la Papelera por defecto; lo definitivo se confirma.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Worker } = require('worker_threads');

const HOME = os.homedir();
const LA = process.env.LOCALAPPDATA || path.join(HOME, 'AppData', 'Local');
const RA = process.env.APPDATA || path.join(HOME, 'AppData', 'Roaming');
const WIN = process.env.WINDIR || 'C:\\Windows';
const GB = 1024 ** 3;

// ---------- Basura segura (se regenera sola) ----------
const JUNK = [
  { id: 'temp', name: 'Archivos temporales', desc: 'Temp de tu usuario (instaladores a medio usar, restos de programas)', paths: [path.join(LA, 'Temp')], olderH: 6, safe: true },
  { id: 'wintemp', name: 'Temporales de Windows', desc: 'C:\\Windows\\Temp', paths: [path.join(WIN, 'Temp')], olderH: 6, admin: true, safe: true },
  { id: 'shaders', name: 'Cachés de shaders (DirectX, NVIDIA, AMD)', desc: 'Se regeneran solas al jugar (el primer arranque de cada juego puede tardar un poco más)', paths: [path.join(LA, 'D3DSCache'), path.join(LA, 'NVIDIA', 'DXCache'), path.join(LA, 'NVIDIA', 'GLCache'), path.join(LA, 'AMD', 'DxCache'), path.join(LA, 'AMD', 'DxcCache'), path.join(LA, 'AMD', 'GLCache')], safe: true },
  { id: 'browsers', name: 'Caché de navegadores', desc: 'Chrome, Edge, Brave, Opera y Firefox (no toca contraseñas, historial ni sesiones)', paths: [path.join(LA, 'Google', 'Chrome', 'User Data', 'Default', 'Cache'), path.join(LA, 'Google', 'Chrome', 'User Data', 'Default', 'Code Cache'), path.join(LA, 'Microsoft', 'Edge', 'User Data', 'Default', 'Cache'), path.join(LA, 'Microsoft', 'Edge', 'User Data', 'Default', 'Code Cache'), path.join(LA, 'BraveSoftware', 'Brave-Browser', 'User Data', 'Default', 'Cache'), path.join(RA, 'Opera Software', 'Opera Stable', 'Cache'), path.join(LA, 'Mozilla', 'Firefox', 'Profiles')], sub: { 'Profiles': 'cache2' }, safe: true },
  { id: 'apps', name: 'Caché de apps (Discord, Teams, Spotify, Steam web)', desc: 'Imágenes y datos temporales de apps de chat y música', paths: [path.join(RA, 'discord', 'Cache'), path.join(RA, 'discord', 'Code Cache'), path.join(LA, 'Packages', 'MSTeams_8wekyb3d8bbwe', 'LocalCache', 'Microsoft', 'MSTeams', 'EBWebView', 'Default', 'Cache'), path.join(LA, 'Spotify', 'Data'), path.join(LA, 'Steam', 'htmlcache')], safe: true },
  { id: 'dev', name: 'Cachés de programación (npm, pip, uv, NuGet, yarn)', desc: 'Paquetes descargados que se pueden volver a bajar', paths: [path.join(LA, 'npm-cache'), path.join(LA, 'pip', 'Cache'), path.join(LA, 'uv', 'cache'), path.join(LA, 'Yarn', 'Cache'), path.join(LA, 'NuGet', 'v3-cache')], safe: true },
  { id: 'crash', name: 'Volcados e informes de errores', desc: 'CrashDumps y Windows Error Reporting', paths: [path.join(LA, 'CrashDumps'), path.join(LA, 'Microsoft', 'Windows', 'WER'), 'C:\\ProgramData\\Microsoft\\Windows\\WER'], safe: true },
  { id: 'thumbs', name: 'Caché de miniaturas', desc: 'Windows vuelve a crear las miniaturas de tus fotos y vídeos', paths: [path.join(LA, 'Microsoft', 'Windows', 'Explorer')], match: /^(thumbcache|iconcache)_.*\.db$/i, safe: true },
  { id: 'wu', name: 'Descargas de Windows Update', desc: 'Actualizaciones ya instaladas (necesita permiso de administrador)', paths: [path.join(WIN, 'SoftwareDistribution', 'Download')], admin: true, safe: true },
  { id: 'do', name: 'Optimización de distribución', desc: 'Caché que Windows usa para compartir actualizaciones', paths: [path.join(WIN, 'ServiceProfiles', 'NetworkService', 'AppData', 'Local', 'Microsoft', 'Windows', 'DeliveryOptimization', 'Cache')], admin: true, safe: true },
  { id: 'recycle', name: 'Papelera de reciclaje', desc: 'Lo que ya borraste (vaciarla es definitivo)', recycle: true, safe: false }
];

function walkSize(p, opts = {}, budget = { n: 0, t0: Date.now() }) {
  let total = 0, files = 0;
  const go = (dir, depth) => {
    if (depth > 30 || budget.n > 600000 || Date.now() - budget.t0 > 60000) return;
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      budget.n++;
      const f = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) go(f, depth + 1);
      else if (e.isFile()) { if (opts.match && !opts.match.test(e.name)) continue; try { const st = fs.statSync(f); if (opts.olderH && Date.now() - st.mtimeMs < opts.olderH * 3600e3) continue; total += st.size; files++; } catch (er) {} }
    }
  };
  if (fs.existsSync(p)) go(p, 0);
  return { size: total, files };
}
const firefoxCaches = (profiles) => { try { return fs.readdirSync(profiles).map((d) => path.join(profiles, d, 'cache2')).filter((x) => fs.existsSync(x)); } catch (e) { return []; } };
function junkPaths(j) { return j.paths.flatMap((p) => (/Firefox[\\/]Profiles$/.test(p) ? firefoxCaches(p) : [p])); }

const ps = (script, ms = 60000) => new Promise((res) => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, timeout: ms, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }, (e, out) => res(String(out || ''))));

async function recycleSize() {
  const out = await ps("$s=0;$n=0; Get-ChildItem 'C:\\$Recycle.Bin','D:\\$Recycle.Bin','E:\\$Recycle.Bin','F:\\$Recycle.Bin' -Recurse -Force -File -ErrorAction SilentlyContinue | ForEach-Object { $s+=$_.Length; $n++ }; \"$s $n\"", 60000);
  const [s, n] = out.trim().split(/\s+/).map(Number); return { size: s || 0, files: n || 0 };
}

/** Mide la basura de cada categoría. */
async function junkScan() {
  const out = [];
  for (const j of JUNK) {
    if (j.recycle) { out.push({ ...j, ...(await recycleSize()) }); continue; }
    let size = 0, files = 0; for (const p of junkPaths(j)) { const r = walkSize(p, j); size += r.size; files += r.files; }
    out.push({ id: j.id, name: j.name, desc: j.desc, admin: !!j.admin, safe: j.safe, size, files });
  }
  return out;
}

function deleteInside(p, opts = {}) {
  let freed = 0, failed = 0;
  const go = (dir, depth) => {
    let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of ents) {
      const f = path.join(dir, e.name);
      if (e.isSymbolicLink()) { continue; }
      if (e.isDirectory()) { go(f, depth + 1); try { fs.rmdirSync(f); } catch (er) {} }
      else { if (opts.match && !opts.match.test(e.name)) continue; try { const st = fs.statSync(f); if (opts.olderH && Date.now() - st.mtimeMs < opts.olderH * 3600e3) continue; fs.unlinkSync(f); freed += st.size; } catch (er) { failed++; } }
    }
  };
  if (fs.existsSync(p)) go(p, 0);
  return { freed, failed };
}

/** Limpia las categorías elegidas. Las que piden administrador se hacen en una ventana elevada (Windows pide permiso). */
async function junkClean(ids) {
  let freed = 0, failed = 0; const admin = [];
  for (const id of ids) {
    const j = JUNK.find((x) => x.id === id); if (!j) continue;
    if (j.recycle) { const before = (await recycleSize()).size; await ps('Clear-RecycleBin -Force -ErrorAction SilentlyContinue'); freed += Math.max(0, before - (await recycleSize()).size); continue; }
    if (j.admin) { admin.push(j); continue; }
    for (const p of junkPaths(j)) { const r = deleteInside(p, j); freed += r.freed; failed += r.failed; }
  }
  if (admin.length && process.platform === 'win32') {
    const before = (await ps('(Get-PSDrive C).Free')).trim();
    const lines = admin.flatMap((j) => j.paths.map((p) => `Get-ChildItem -LiteralPath '${p.replace(/'/g, "''")}' -Force -ErrorAction SilentlyContinue | Remove-Item -Recurse -Force -ErrorAction SilentlyContinue`));
    if (admin.some((j) => j.id === 'wu')) lines.unshift('Stop-Service wuauserv -Force -ErrorAction SilentlyContinue'), lines.push('Start-Service wuauserv -ErrorAction SilentlyContinue');
    const f = path.join(os.tmpdir(), 'kitsu-limpieza-admin.ps1'); fs.writeFileSync(f, lines.join('\r\n'), 'utf8');
    await ps(`Start-Process powershell -Verb RunAs -Wait -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File','${f}'`, 180000);
    try { fs.unlinkSync(f); } catch (e) {}
    const after = (await ps('(Get-PSDrive C).Free')).trim();
    freed += Math.max(0, (+after || 0) - (+before || 0));
  }
  return { freed, failed };
}

// ---------- Escaneo de una unidad o carpeta en un hilo aparte ----------
const WORKER = `
const { parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path');
const root = workerData.root, minDup = workerData.minDup, topN = workerData.topN;
const SKIP = /^(\\$Recycle\\.Bin|System Volume Information|\\$WinREAgent|Config\\.Msi|Recovery|pagefile\\.sys|hiberfil\\.sys|swapfile\\.sys|DumpStack\\.log\\.tmp)$/i;
const dirs = new Map(); let big = [], minBig = 0, files = 0, total = 0, seen = 0, t0 = Date.now(), last = 0;
const bySize = new Map();
function addBig(f, s, m) { if (big.length < topN) { big.push({ f, s, m }); if (big.length === topN) { big.sort((a, b) => b.s - a.s); minBig = big[big.length - 1].s; } return; } if (s <= minBig) return; big[big.length - 1] = { f, s, m }; big.sort((a, b) => b.s - a.s); minBig = big[big.length - 1].s; }
function walk(dir, depth, chain) {
  let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
  for (const e of ents) {
    if (depth === 0 && SKIP.test(e.name)) continue;
    const f = path.join(dir, e.name);
    if (e.isSymbolicLink()) continue;
    if (e.isDirectory()) { if (/^(\\$Recycle\\.Bin|System Volume Information)$/i.test(e.name)) continue; walk(f, depth + 1, depth < 3 ? chain.concat(f) : chain); continue; }
    if (!e.isFile()) continue;
    let st; try { st = fs.statSync(f); } catch (er) { continue; }
    const s = st.size; files++; total += s;
    for (const d of chain) dirs.set(d, (dirs.get(d) || 0) + s);
    addBig(f, s, st.mtimeMs);
    if (s >= minDup) { const k = s; const a = bySize.get(k); if (a) a.push(f); else bySize.set(k, [f]); }
    if (++seen % 5000 === 0 && Date.now() - last > 400) { last = Date.now(); parentPort.postMessage({ type: 'progress', files, total, dir: dir.slice(-80) }); }
  }
}
walk(root, 0, [root]);
const tree = [...dirs.entries()].map(([d, s]) => ({ d, s, depth: path.relative(root, d) ? path.relative(root, d).split(path.sep).length : 0 }));
const dupCands = [...bySize.entries()].filter(([, a]) => a.length > 1).map(([s, a]) => ({ s: +s, files: a }));
parentPort.postMessage({ type: 'done', root, files, total, ms: Date.now() - t0, tree, big: big.sort((a, b) => b.s - a.s), dupCands });
`;
let current = null;
function scan(root, { onProgress, minDup = 1024 * 1024, topN = 200 } = {}) {
  if (current) { try { current.terminate(); } catch (e) {} }
  return new Promise((resolve, reject) => {
    const w = new Worker(WORKER, { eval: true, workerData: { root, minDup, topN } });
    current = w;
    w.on('message', (m) => { if (m.type === 'progress') onProgress && onProgress(m); else if (m.type === 'done') { current = null; resolve(m); } });
    w.on('error', (e) => { current = null; reject(e); });
    w.on('exit', (code) => { if (current === w) { current = null; reject(new Error('Escaneo cancelado')); } });
  });
}
function cancel() { if (current) { try { current.terminate(); } catch (e) {} current = null; } }

// ---------- Duplicados: mismo tamaño → huella parcial → huella completa ----------
function partialHash(f, size) {
  const fd = fs.openSync(f, 'r'); const h = crypto.createHash('sha1'); const n = 65536; const b = Buffer.alloc(Math.min(n, size));
  try { fs.readSync(fd, b, 0, b.length, 0); h.update(b); if (size > n * 2) { fs.readSync(fd, b, 0, b.length, size - b.length); h.update(b); } } finally { fs.closeSync(fd); }
  return h.digest('hex');
}
function fullHash(f) {
  return new Promise((res, rej) => { const h = crypto.createHash('sha1'); fs.createReadStream(f, { highWaterMark: 1 << 20 }).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex'))).on('error', rej); });
}
const SYS = /\\(Windows|Program Files|Program Files \(x86\)|ProgramData)\\|\\AppData\\|\\node_modules\\|\\\.git\\|\\(steamapps|Epic Games|XboxGames|WindowsApps)\\|\.(dll|sys|exe|pak|ucas|utoc|vpk|bundle|assets|data|bin|cab|msi)$/i;
async function duplicates(cands, { onProgress, includeSystem = false } = {}) {
  const groups = []; let done = 0;
  const list = cands.map((c) => ({ ...c, files: includeSystem ? c.files : c.files.filter((f) => !SYS.test(f)) })).filter((c) => c.files.length > 1).sort((a, b) => b.s * (b.files.length - 1) - a.s * (a.files.length - 1));
  for (const c of list) {
    done++; if (onProgress && done % 20 === 0) onProgress({ done, total: list.length });
    const byP = new Map();
    for (const f of c.files) { try { const k = partialHash(f, c.s); (byP.get(k) || byP.set(k, []).get(k)).push(f); } catch (e) {} }
    for (const fsame of byP.values()) {
      if (fsame.length < 2) continue;
      const byF = new Map();
      for (const f of fsame) { try { const k = await fullHash(f); (byF.get(k) || byF.set(k, []).get(k)).push(f); } catch (e) {} }
      for (const g of byF.values()) if (g.length > 1) {
        const items = g.map((f) => { let m = 0; try { m = fs.statSync(f).mtimeMs; } catch (e) {} return { f, m }; }).sort((a, b) => a.m - b.m || a.f.length - b.f.length);
        groups.push({ size: c.s, waste: c.s * (g.length - 1), files: items });   // el primero (más antiguo) se propone conservar
      }
    }
  }
  return groups.sort((a, b) => b.waste - a.waste);
}

// ---------- Borrar: Papelera (por defecto) o definitivo ----------
async function remove(files, { permanent = false } = {}) {
  const ok = [], bad = [];
  const list = files.filter((f) => typeof f === 'string' && f.length > 3 && !/^[A-Za-z]:\\?$/.test(f) && !/^[A-Za-z]:\\(Windows|Program Files( \(x86\))?|ProgramData)(\\|$)/i.test(f) && path.resolve(f) !== HOME);
  if (permanent) { for (const f of list) { try { const st = fs.statSync(f); fs.rmSync(f, { recursive: true, force: true }); ok.push({ f, s: st.size }); } catch (e) { bad.push(f); } } return { ok, bad }; }
  const tmp = path.join(os.tmpdir(), 'kitsu-papelera-' + Date.now() + '.txt'); fs.writeFileSync(tmp, list.join('\n'), 'utf8');
  const out = await ps(`Add-Type -AssemblyName Microsoft.VisualBasic; Get-Content -LiteralPath '${tmp}' -Encoding UTF8 | ForEach-Object { $p = $_; try { $s = (Get-Item -LiteralPath $p -Force).Length; if (Test-Path -LiteralPath $p -PathType Container) { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteDirectory($p, 'OnlyErrorDialogs', 'SendToRecycleBin') } else { [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile($p, 'OnlyErrorDialogs', 'SendToRecycleBin') }; "OK|$s|$p" } catch { "ERR|0|$p" } }`, 300000);
  try { fs.unlinkSync(tmp); } catch (e) {}
  for (const l of out.split(/\r?\n/)) { const [k, s, ...p] = l.split('|'); if (k === 'OK') ok.push({ f: p.join('|'), s: +s || 0 }); else if (k === 'ERR') bad.push(p.join('|')); }
  return { ok, bad };
}

// ---------- Unidades y procesos ----------
async function drives() {
  const out = await ps("Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3 } | ForEach-Object { '{0}|{1}|{2}|{3}' -f $_.DeviceID, $_.VolumeName, $_.Size, $_.FreeSpace }", 20000);
  return out.split(/\r?\n/).filter(Boolean).map((l) => { const [letter, label, size, free] = l.split('|'); return { letter, label, size: +size || 0, free: +free || 0 }; }).filter((d) => d.size);
}
async function processes() {
  const out = await ps("Get-Process | Where-Object { $_.WorkingSet64 -gt 80MB } | Sort-Object WorkingSet64 -Descending | Select-Object -First 25 | ForEach-Object { '{0}|{1}|{2}|{3}|{4}' -f $_.Id, $_.ProcessName, $_.WorkingSet64, [math]::Round($_.CPU), ($_.MainWindowTitle -replace '\\|',' ') }", 20000);
  const SYSP = /^(System|Registry|smss|csrss|wininit|winlogon|services|lsass|svchost|dwm|explorer|fontdrvhost|Memory Compression|MsMpEng|SecurityHealthService|audiodg|sihost|ctfmon|RuntimeBroker|StartMenuExperienceHost|ShellExperienceHost|SearchHost|TextInputHost|electron|Kitsu)$/i;
  return out.split(/\r?\n/).filter(Boolean).map((l) => { const [pid, name, mem, cpu, title] = l.split('|'); return { pid: +pid, name, mem: +mem, cpu: +cpu || 0, title, system: SYSP.test(name) }; });
}
// ---------- Papelera de reciclaje ----------
// Lista lo que hay en la Papelera (todas las unidades) con su ubicación original y fecha de borrado.
async function recycleList() {
  // PowerShell escribe el resultado en un archivo UTF-8 (por la consola llegaba con caracteres intercalados)
  const tmp = path.join(os.tmpdir(), 'kitsu-papelera-' + Date.now() + '.txt');
  await ps(`$sh = New-Object -ComObject Shell.Application; $rb = $sh.Namespace(0xA); $L = New-Object System.Collections.Generic.List[string]
foreach ($i in $rb.Items()) { try { $sz = [int64]$i.ExtendedProperty('Size') } catch { $sz = 0 }; if ($i.IsFolder) { try { $sz = (Get-ChildItem -LiteralPath $i.Path -Recurse -Force -File -ErrorAction SilentlyContinue | Measure-Object Length -Sum).Sum } catch {} }
  $L.Add(('{0}|{1}|{2}|{3}|{4}' -f ($i.Name -replace '[|]',' '), ($rb.GetDetailsOf($i, 1) -replace '[|]',' '), $rb.GetDetailsOf($i, 2), [int64]$sz, $i.Path)) }
[IO.File]::WriteAllLines('${tmp.replace(/'/g, "''")}', $L, (New-Object System.Text.UTF8Encoding $false))`, 120000);
  let out = ''; try { out = fs.readFileSync(tmp, 'utf8'); fs.unlinkSync(tmp); } catch (e) {}
  const clean = (t) => String(t || '').replace(/[\u0000\u200e\u200f\u202a-\u202e]/g, '').trim();   // Windows mete caracteres invisibles
  const items = out.split(/\r?\n/).filter((l) => l.includes('|')).map((l) => { const [name, from, when, size, ...p] = l.split('|'); return { name: clean(name), from: clean(from), when: clean(when), size: +size || 0, path: clean(p.join('|')) }; }).filter((x) => x.path);
  items.sort((a, b) => b.size - a.size);
  const byDrive = {};
  for (const it of items) { const d = (it.path.match(/^[A-Za-z]:/) || ['?'])[0].toUpperCase(); byDrive[d] = (byDrive[d] || 0) + it.size; }
  return { items, total: items.reduce((a, x) => a + x.size, 0), byDrive };
}
const inRecycle = (p) => /^[A-Za-z]:\\\$Recycle\.Bin\\/i.test(String(p || ''));
/** Vacía la Papelera (todas las unidades o una) — definitivo. */
async function recycleEmpty(drive) {
  const before = (await recycleList()).total;
  await ps(drive ? `Clear-RecycleBin -DriveLetter '${String(drive).replace(/[^A-Za-z]/g, '').slice(0, 1)}' -Force -ErrorAction SilentlyContinue` : 'Clear-RecycleBin -Force -ErrorAction SilentlyContinue', 300000);
  const after = (await recycleList()).total;
  return { freed: Math.max(0, before - after) };
}
/** Restaura elementos a su carpeta original (si ya existe uno igual, añade « (restaurado)»). */
async function recycleRestore(items) {
  const ok = [], bad = [];
  for (const it of items || []) {
    if (!inRecycle(it.path) || !it.from) { bad.push(it.name); continue; }
    try {
      fs.mkdirSync(it.from, { recursive: true });
      let dst = path.join(it.from, it.name);
      if (fs.existsSync(dst)) { const e = path.extname(it.name); dst = path.join(it.from, path.basename(it.name, e) + ' (restaurado)' + e); }
      fs.renameSync(it.path, dst);
      const meta = it.path.replace(/\\\$R([^\\]+)$/, '\\$I$1'); try { fs.unlinkSync(meta); } catch (e) {}
      ok.push(dst);
    } catch (e) { bad.push(it.name); }
  }
  return { ok, bad };
}
/** Elimina definitivamente elementos sueltos de la Papelera. */
async function recycleDelete(items) {
  let freed = 0; const bad = [];
  for (const it of items || []) {
    if (!inRecycle(it.path)) { bad.push(it.name); continue; }
    try { fs.rmSync(it.path, { recursive: true, force: true }); freed += it.size || 0; const meta = it.path.replace(/\\\$R([^\\]+)$/, '\\$I$1'); try { fs.unlinkSync(meta); } catch (e) {} } catch (e) { bad.push(it.name); }
  }
  return { freed, bad };
}

const killProc = (pid) => new Promise((res) => execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (e) => res(!e)));

module.exports = { JUNK, junkScan, junkClean, scan, cancel, duplicates, remove, drives, processes, killProc, recycleList, recycleEmpty, recycleRestore, recycleDelete, inRecycle, GB };
