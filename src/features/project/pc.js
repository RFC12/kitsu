// Asistente de PC de Kitsu: herramientas REALES sobre tu Windows (hora, discos, hardware, archivos,
// programas, procesos, red y comandos) para que la IA local consulte y actúe en vez de dar instrucciones
// genéricas. Leer es libre; escribir, mover, borrar, cerrar programas o comandos con cambios piden permiso.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { scrub, clip, classifyCommand } = require('./workspace');
const knowledge = require('./knowledge');
const hw = require('./hw');

const IS_WIN = process.platform === 'win32';
const HOME = os.homedir();
const fmtB = (b) => (b >= 1024 ** 4 ? (b / 1024 ** 4).toFixed(2) + ' TB' : b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(1) + ' GB' : b >= 1024 ** 2 ? (b / 1024 ** 2).toFixed(1) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');
const SKIP = new Set(['node_modules', '.git', '$Recycle.Bin', 'System Volume Information', 'Windows', 'WinSxS', '$WINDOWS.~BT', 'ProgramData', '__pycache__', '.cache', 'Temp', 'INetCache']);
const SENSITIVE = /(\\|\/)(\.ssh|\.aws|\.gnupg|\.azure|\.docker)(\\|\/|$)|login data|cookies|web data|local state|\.git-credentials|credentials|\.kdbx$|wallet|\.pem$|\.pfx$|\.p12$|id_rsa|id_ed25519|\.env$|secrets?\./i;
const READONLY_CMD = /^\s*(get-[\w-]+|test-[\w-]+|measure-[\w-]+|select-[\w-]+|where-object|sort-object|format-[\w-]+|resolve-path|systeminfo|whoami|hostname|ipconfig(\s+\/all)?|tasklist|dir|ls|type|cat|echo|ping|nslookup|tracert|netstat|route\s+print|wmic\s+\w+\s+get|ver|date\s+\/t|time\s+\/t|powercfg\s+\/(batteryreport|list|a|getactivescheme)|driverquery|winver|\$psversiontable|\[environment\])/i;

function ps(script, ms = 30000) {
  return new Promise((resolve) => {
    if (!IS_WIN) return resolve({ code: 1, out: '', err: 'Solo disponible en Windows' });
    const enc = Buffer.from('$ProgressPreference="SilentlyContinue";[Console]::OutputEncoding=[Text.Encoding]::UTF8;' + script, 'utf16le').toString('base64');
    let tries = 0;
    const go = () => execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], { windowsHide: true, timeout: ms, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8' }, (err, out, errOut) => {
      if (err && err.code === 'EBUSY' && tries++ < 10) return setTimeout(go, 700);   // la "puerta" de PowerShell de Kitsu
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(out || ''), err: String(errOut || '') });
    });
    go();
  });
}
const psJson = async (script, ms) => { const r = await ps(script + ' | ConvertTo-Json -Depth 4 -Compress', ms); try { const j = JSON.parse(r.out.trim() || 'null'); return j == null ? [] : j; } catch (e) { return null; } };
const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);

function expandPath(p) {
  let s = String(p || '').trim().replace(/^["']|["']$/g, '');
  const known = { escritorio: 'Desktop', desktop: 'Desktop', descargas: 'Downloads', downloads: 'Downloads', documentos: 'Documents', documents: 'Documents', imagenes: 'Pictures', imágenes: 'Pictures', fotos: 'Pictures', pictures: 'Pictures', videos: 'Videos', vídeos: 'Videos', musica: 'Music', música: 'Music', music: 'Music' };
  const k = s.toLowerCase().replace(/^~[\\/]?/, '');
  if (known[k]) return path.join(HOME, known[k]);
  if (/^~([\\/]|$)/.test(s)) s = path.join(HOME, s.slice(1));
  s = s.replace(/%([^%]+)%/g, (m, v) => process.env[v] || m);
  if (/^[a-z]:$/i.test(s)) s += '\\';
  return path.resolve(HOME, s);
}
function globRe(pat) {
  const g = String(pat || '*').toLowerCase();
  if (!/[*?]/.test(g)) return { test: (n) => n.toLowerCase().includes(g) };
  const re = new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i');
  return re;
}

// ---------- Definiciones (esquema para el modelo) ----------
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const str = (d) => ({ type: 'string', description: d }); const int = (d) => ({ type: 'integer', description: d }); const bool = (d) => ({ type: 'boolean', description: d });
const DEFS = {
  system_info: ['Real-time info of the user PC: current date/time and time zone, user, PC name, Windows version, uptime, CPU and load, RAM used/free, GPU and VRAM, battery, IP addresses.', S({})],
  disks: ['All drives/partitions with total, used and free space, file system, and the physical disks (model, type).', S({})],
  list_dir: ['List a folder of the PC with sizes and dates. Accepts absolute paths, "~", or names like Escritorio, Descargas, Documentos, Imágenes, C:.', S({ path: str('Folder'), show_hidden: bool('Include hidden files'), sort_by: str('name|size|date — use size for "what takes most space"') }, ['path'])],
  find_files: ['Search files/folders by name or pattern (e.g. "*.pdf", "factura", "*.mp4") under a folder (default: the user profile). Returns paths, sizes and dates.', S({ pattern: str('Name part or glob'), root: str('Folder to search (default user profile)'), min_size_mb: int('Only files bigger than this'), max_results: int('Default 60') }, ['pattern'])],
  folder_size: ['Total size of a folder and its biggest subfolders/files (to find what uses space).', S({ path: str('Folder') }, ['path'])],
  read_file: ['Read a file of the PC: text, code, Word, Excel, PowerPoint or PDF (returns text).', S({ path: str('File'), start_line: int('From line'), end_line: int('To line') }, ['path'])],
  write_file: ['Create or overwrite a text file (asks the user if it already exists or is outside the user folder).', S({ path: str('File'), content: str('Full content') }, ['path', 'content'])],
  copy_path: ['Copy a file or folder.', S({ from: str('Source'), to: str('Destination') }, ['from', 'to'])],
  move_path: ['Move or rename a file or folder (asks the user).', S({ from: str('Source'), to: str('Destination') }, ['from', 'to'])],
  delete_path: ['Send a file or folder to the Recycle Bin (asks the user).', S({ path: str('File or folder') }, ['path'])],
  open_item: ['Open a file, folder, program or web address on the PC (like double click).', S({ target: str('Path, app name or URL') }, ['target'])],
  installed_apps: ['List installed programs with version and publisher (optionally filtered).', S({ filter: str('Name filter') })],
  processes: ['Running programs/processes with memory and CPU use (top N).', S({ sort_by: str('memory|cpu'), top: int('Default 20'), filter: str('Name filter') })],
  kill_process: ['Close a program/process by name or PID (asks the user).', S({ name: str('Process name'), pid: int('PID') })],
  view_image: ['Look at an image file on the PC (photo, screenshot, scan) and describe it / read its text with the local vision model. Use it whenever the user asks what an image shows.', S({ path: str('Image file (png, jpg, webp, gif, bmp)'), question: str('What to look for in the image') }, ['path'])],
  screenshot: ['Take a screenshot of the user\'s screen RIGHT NOW and look at it (errors on screen, what is open, "what do you see on my screen").', S({ question: str('What to look for'), save_to: str('Optional: folder or file path to also save the PNG') })],
  translate_file: ['Translate a document or image on the PC (Word, Excel, PowerPoint, PDF, PNG/JPG…) into another language keeping the original layout. Creates a NEW file next to the original (the original is untouched).', S({ path: str('File to translate'), language: str('Target language in Spanish, e.g. Inglés, Español, Japonés') }, ['path', 'language'])],
  software: ['Search, install or update programs and runtimes with winget (DirectX, Visual C++ redistributables, Java, .NET, XNA, Vulkan, drivers tools, any app). install/upgrade ask the user first.', S({ action: str('search | install | upgrade | list-upgrades'), name: str('Program or alias: directx, vcredist, java, java8, dotnet, dotnet-desktop, xna, vulkan, 7zip, python, git, node… or a winget id') }, ['action'])],
  run_powershell: ['Run a PowerShell command on the PC and get the real output. Read-only commands (Get-*, ipconfig, systeminfo…) run directly; anything that changes the PC asks the user.', S({ command: str('PowerShell command'), timeout_seconds: int('Default 60') }, ['command'])]
};

function createPcWorkspace(hooks = {}) {
  const confirm = (q) => (hooks.confirm ? hooks.confirm(q) : Promise.resolve(false));
  const emit = (e) => { try { hooks.onEvent && hooks.onEvent(e); } catch (er) {} };
  const insideHome = (p) => { const r = path.relative(HOME, p); return !r.startsWith('..') && !path.isAbsolute(r); };
  const tools = {};

  tools.system_info = async () => {
    const now = new Date();
    const h = await hw.probe().catch(() => null);
    const extra = IS_WIN ? await psJson("$b=Get-CimInstance Win32_Battery; $c=(Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average; $o=Get-CimInstance Win32_OperatingSystem; [pscustomobject]@{ os=$o.Caption+' '+$o.Version; boot=$o.LastBootUpTime.ToString('o'); load=$c; bat=$(if($b){$b.EstimatedChargeRemaining}else{$null}); plugged=$(if($b){$b.BatteryStatus -eq 2}else{$null}); ip=@(Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254*' } | ForEach-Object { $_.InterfaceAlias + ': ' + $_.IPAddress }) }", 25000) : null;
    const up = os.uptime();
    const L = [
      `Fecha y hora: ${now.toLocaleString('es-ES', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })} (zona ${Intl.DateTimeFormat().resolvedOptions().timeZone}, UTC${-now.getTimezoneOffset() / 60 >= 0 ? '+' : ''}${-now.getTimezoneOffset() / 60})`,
      `Fecha en el idioma del usuario (cópiala tal cual, no la traduzcas): ${now.toLocaleDateString(hooks.lang || process.env.KITSU_LANG || 'es', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`,
      `Exact: weekday=${now.toLocaleDateString('en-US', { weekday: 'long' })}, date=${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}, time=${now.toTimeString().slice(0, 8)}`,
      `Usuario: ${os.userInfo().username} · Equipo: ${os.hostname()}`,
      `Sistema: ${(extra && extra.os) || os.type() + ' ' + os.release()} · encendido hace ${Math.floor(up / 86400)} d ${Math.floor((up % 86400) / 3600)} h ${Math.floor((up % 3600) / 60)} min`,
      `CPU: ${h ? h.cpu.name + ` (${h.cpu.cores} núcleos / ${h.cpu.threads} hilos)` : os.cpus()[0].model}${extra && extra.load != null ? ' · uso ' + extra.load + ' %' : ''}`,
      `RAM: ${fmtB(os.totalmem())} total · ${fmtB(os.totalmem() - os.freemem())} en uso · ${fmtB(os.freemem())} libre (${Math.round((1 - os.freemem() / os.totalmem()) * 100)} % usado)`,
      h && h.gpuName ? `GPU: ${h.gpuName} · VRAM ${fmtB(h.vram)}${h.vramFree ? ' (' + fmtB(h.vramFree) + ' libre)' : ''}` : 'GPU: no detectada',
      extra && extra.bat != null ? `Batería: ${extra.bat} %${extra.plugged ? ' (cargando)' : ''}` : 'Batería: no tiene (PC de escritorio)',
      extra && arr(extra.ip).length ? 'Red: ' + arr(extra.ip).join(' · ') : ''
    ].filter(Boolean);
    return { ok: true, text: L.join('\n') };
  };

  tools.disks = async () => {
    const j = await psJson("$m=@{}; foreach($d in Get-CimInstance Win32_DiskDrive){ foreach($p in (Get-CimAssociatedInstance -InputObject $d -ResultClassName Win32_DiskPartition)){ foreach($l in (Get-CimAssociatedInstance -InputObject $p -ResultClassName Win32_LogicalDisk)){ $m[$l.DeviceID]=$d.Model.Trim() } } }; Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3,4 } | ForEach-Object { [pscustomobject]@{ l=$_.DeviceID; n=$_.VolumeName; fs=$_.FileSystem; size=[int64]$_.Size; free=[int64]$_.FreeSpace; t=$_.DriveType; disk=$m[$_.DeviceID] } }", 40000);
    const list = arr(j);
    if (!list.length) return { ok: false, text: 'No pude leer las unidades.' };
    const rows = list.map((d) => `| ${d.l} | ${d.n || '—'} | ${d.disk || (d.t === 2 ? 'Extraíble' : d.t === 4 ? 'Red' : '—')} | ${fmtB(d.size)} | ${fmtB(d.size - d.free)} | **${fmtB(d.free)}** | ${d.size ? Math.round((1 - d.free / d.size) * 100) : 0} % | ${d.fs || ''} |`);
    const tot = list.reduce((a, d) => [a[0] + d.size, a[1] + d.free], [0, 0]);
    return { ok: true, text: '| Unidad | Nombre | Disco físico | Total | Usado | Libre | % usado | Formato |\n|---|---|---|---|---|---|---|---|\n' + rows.join('\n') + `\n\nTotal: ${fmtB(tot[0])} · libre ${fmtB(tot[1])}` };
  };

  tools.list_dir = async ({ path: p, show_hidden = false, sort_by = 'name' }) => {
    const abs = expandPath(p);
    if (SENSITIVE.test(abs) && !(await confirm({ kind: 'outside', title: 'Mirar una carpeta sensible', detail: abs }))) return { ok: false, text: 'El usuario no autorizó ver esa carpeta.' };
    let ents; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return { ok: false, text: 'No pude abrir ' + abs + ': ' + e.code }; }
    if (!show_hidden) ents = ents.filter((e) => !/^(\.|desktop\.ini$|thumbs\.db$|ntuser)/i.test(e.name));
    const rows = ents.slice(0, 400).map((e) => { let st = null; try { st = fs.statSync(path.join(abs, e.name)); } catch (er) {} return { d: e.isDirectory(), n: e.name, s: st && !e.isDirectory() ? st.size : 0, t: st ? st.mtime : null }; })
      
      .sort(sort_by === 'size' ? (a, b) => b.s - a.s : sort_by === 'date' ? (a, b) => (b.t || 0) - (a.t || 0) : (a, b) => (b.d - a.d) || a.n.localeCompare(b.n));
    const dirs = rows.filter((r) => r.d).length, files = rows.length - dirs;
    return { ok: true, text: `${abs} — ${dirs} carpetas, ${files} archivos${ents.length > 400 ? ' (muestro 400)' : ''}\n` + rows.map((r) => `${r.d ? '📁' : '📄'} ${r.n}${r.d ? '' : '  ' + fmtB(r.s)}${r.t ? '  ' + r.t.toISOString().slice(0, 16).replace('T', ' ') : ''}`).join('\n') };
  };

  tools.find_files = async ({ pattern, root, min_size_mb = 0, max_results = 60 }) => {
    const base = expandPath(root || HOME);
    const re = globRe(pattern); const max = Math.min(300, max_results || 60); const minB = (+min_size_mb || 0) * 1024 * 1024;
    const out = []; let seen = 0; const t0 = Date.now();
    const walk = (dir, depth) => {
      if (out.length >= max || depth > 12 || seen > 250000 || Date.now() - t0 > 25000) return;
      let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
      for (const e of ents) {
        seen++;
        const full = path.join(dir, e.name);
        if (e.isDirectory()) { if (re.test(e.name) && !minB) out.push({ p: full, d: true }); if (!SKIP.has(e.name) && !(e.name === 'AppData' && dir === HOME && !/appdata/i.test(base))) walk(full, depth + 1); }
        else if (re.test(e.name)) { let st; try { st = fs.statSync(full); } catch (er) { continue; } if (st.size >= minB) out.push({ p: full, s: st.size, t: st.mtime }); }
        if (out.length >= max) return;
      }
    };
    walk(base, 0);
    const timeout = Date.now() - t0 > 25000;
    return { ok: true, text: out.length ? out.map((r) => `${r.d ? '📁' : '📄'} ${r.p}${r.d ? '' : '  ' + fmtB(r.s) + '  ' + r.t.toISOString().slice(0, 10)}`).join('\n') + `\n[${out.length} resultado(s) en ${base}${timeout ? ' — búsqueda cortada por tiempo; afina la carpeta' : ''}]` : `Nada coincide con "${pattern}" en ${base}.` };
  };

  tools.folder_size = async ({ path: p }) => {
    const abs = expandPath(p); const t0 = Date.now(); let cut = false;
    const sizeOf = (dir, depth) => { let tot = 0; let ents; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return 0; } for (const e of ents) { if (Date.now() - t0 > 40000) { cut = true; break; } const f = path.join(dir, e.name); try { if (e.isDirectory()) tot += sizeOf(f, depth + 1); else if (e.isFile()) tot += fs.statSync(f).size; } catch (er) {} } return tot; };
    let ents; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch (e) { return { ok: false, text: 'No pude abrir ' + abs }; }
    const parts = ents.map((e) => { const f = path.join(abs, e.name); let s = 0; try { s = e.isDirectory() ? sizeOf(f, 1) : fs.statSync(f).size; } catch (er) {} return { n: e.name, d: e.isDirectory(), s }; }).sort((a, b) => b.s - a.s);
    const tot = parts.reduce((a, x) => a + x.s, 0);
    return { ok: true, text: `${abs}: ${fmtB(tot)}${cut ? ' (aprox.: cortado por tiempo)' : ''}\nLo que más ocupa:\n` + parts.slice(0, 20).map((x) => `${x.d ? '📁' : '📄'} ${x.n} — ${fmtB(x.s)} (${tot ? Math.round(x.s / tot * 100) : 0} %)`).join('\n') };
  };

  tools.read_file = async ({ path: p, start_line = 1, end_line = 0 }) => {
    const abs = expandPath(p);
    if (SENSITIVE.test(abs) && !(await confirm({ kind: 'outside', title: 'Leer un archivo sensible', detail: abs }))) return { ok: false, text: 'El usuario no autorizó leer ese archivo.' };
    if (!fs.existsSync(abs)) return { ok: false, text: 'No existe: ' + abs };
    if (fs.statSync(abs).isDirectory()) return tools.list_dir({ path: abs });
    const d = await knowledge.extract(abs, { python: hooks.python });
    if (d.image) return tools.view_image({ path: abs });
    if (d.error) return { ok: false, text: d.error };
    const lines = String(d.text || '').split(/\r?\n/);
    const s = Math.max(1, +start_line || 1), e = Math.min(lines.length, +end_line || s + 299);
    return { ok: true, text: `${abs} (${fmtB(d.bytes)}, ${lines.length} líneas)\n` + clip(lines.slice(s - 1, e).join('\n'), 24000) + (e < lines.length ? `\n[líneas ${s}-${e} de ${lines.length}; pide start_line=${e + 1} para seguir]` : '') };
  };

  tools.write_file = async ({ path: p, content }) => {
    const abs = expandPath(p); const exists = fs.existsSync(abs);
    if ((exists || !insideHome(abs)) && !(await confirm({ kind: exists ? 'delete' : 'outside', title: exists ? 'Sobrescribir archivo' : 'Escribir fuera de tu carpeta de usuario', detail: abs }))) return { ok: false, text: 'El usuario no autorizó escribir ' + abs };
    fs.mkdirSync(path.dirname(abs), { recursive: true }); fs.writeFileSync(abs, String(content || ''), 'utf8');
    emit({ type: 'pc-change', what: exists ? 'sobrescrito' : 'creado', path: abs });
    return { ok: true, text: (exists ? 'Sobrescrito: ' : 'Creado: ') + abs };
  };
  tools.copy_path = async ({ from, to }) => {
    const a = expandPath(from), b = expandPath(to);
    if (!fs.existsSync(a)) return { ok: false, text: 'No existe: ' + a };
    if ((fs.existsSync(b) || !insideHome(b)) && !(await confirm({ kind: 'outside', title: 'Copiar (el destino existe o está fuera de tu carpeta)', detail: a + '\n→ ' + b }))) return { ok: false, text: 'No autorizado.' };
    fs.cpSync(a, b, { recursive: true, force: true }); emit({ type: 'pc-change', what: 'copiado', path: b });
    return { ok: true, text: 'Copiado a ' + b };
  };
  tools.move_path = async ({ from, to }) => {
    const a = expandPath(from), b = expandPath(to);
    if (!fs.existsSync(a)) return { ok: false, text: 'No existe: ' + a };
    if (!(await confirm({ kind: 'command', title: 'Mover / renombrar', detail: a + '\n→ ' + b }))) return { ok: false, text: 'El usuario no autorizó mover.' };
    fs.mkdirSync(path.dirname(b), { recursive: true });
    try { fs.renameSync(a, b); } catch (e) { fs.cpSync(a, b, { recursive: true }); fs.rmSync(a, { recursive: true, force: true }); }
    emit({ type: 'pc-change', what: 'movido', path: b });
    return { ok: true, text: 'Movido a ' + b };
  };
  tools.delete_path = async ({ path: p }) => {
    const abs = expandPath(p);
    if (!fs.existsSync(abs)) return { ok: false, text: 'No existe: ' + abs };
    if (/^[a-z]:\\?$/i.test(abs) || abs === HOME || /^[a-z]:\\(windows|program files)/i.test(abs)) return { ok: false, text: 'Por seguridad Kitsu no borra unidades completas, tu carpeta de usuario ni carpetas del sistema.' };
    if (!(await confirm({ kind: 'delete', title: 'Enviar a la Papelera', detail: abs }))) return { ok: false, text: 'El usuario no autorizó borrar.' };
    const isDir = fs.statSync(abs).isDirectory();
    const r = await ps(`Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::${isDir ? 'DeleteDirectory' : 'DeleteFile'}('${abs.replace(/'/g, "''")}','OnlyErrorDialogs','SendToRecycleBin'); 'ok'`);
    emit({ type: 'pc-change', what: 'a la Papelera', path: abs });
    return { ok: /ok/.test(r.out), text: /ok/.test(r.out) ? 'Enviado a la Papelera (se puede recuperar): ' + abs : 'No pude borrarlo: ' + r.err.slice(0, 200) };
  };
  tools.open_item = async ({ target }) => {
    const t = String(target || '').trim();
    if (/^https?:\/\//i.test(t)) { hooks.openExternal && hooks.openExternal(t); return { ok: true, text: 'Abierto en el navegador: ' + t }; }
    const abs = expandPath(t);
    if (fs.existsSync(abs)) { hooks.openPath && hooks.openPath(abs); return { ok: true, text: 'Abierto: ' + abs }; }
    const r = await ps(`Start-Process '${t.replace(/'/g, "''")}'; 'ok'`, 15000);
    return { ok: /ok/.test(r.out), text: /ok/.test(r.out) ? 'Abierto: ' + t : 'No encontré "' + t + '".' };
  };
  tools.installed_apps = async ({ filter = '' }) => {
    const j = await psJson("Get-ItemProperty 'HKLM:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\Software\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*' | Where-Object { $_.DisplayName -and -not $_.SystemComponent } | ForEach-Object { [pscustomobject]@{ n=$_.DisplayName; v=$_.DisplayVersion; p=$_.Publisher; s=$_.EstimatedSize } }", 40000);
    let list = arr(j); const seen = new Set(); list = list.filter((a) => !seen.has(a.n) && seen.add(a.n));
    if (filter) { const f = filter.toLowerCase(); list = list.filter((a) => (a.n + ' ' + (a.p || '')).toLowerCase().includes(f)); }
    list.sort((a, b) => a.n.localeCompare(b.n));
    return { ok: true, text: `${list.length} programa(s)${filter ? ' que coinciden con "' + filter + '"' : ''}:\n` + list.slice(0, 250).map((a) => `- ${a.n}${a.v ? ' ' + a.v : ''}${a.p ? ' · ' + a.p : ''}${a.s ? ' · ' + fmtB(a.s * 1024) : ''}`).join('\n') };
  };
  tools.processes = async ({ sort_by = 'memory', top = 20, filter = '' }) => {
    const j = await psJson(`Get-Process | Where-Object { $_.Name -like '*${String(filter).replace(/'/g, '')}*' } | Group-Object Name | ForEach-Object { [pscustomobject]@{ n=$_.Name; c=$_.Count; m=($_.Group | Measure-Object WorkingSet64 -Sum).Sum; cpu=[math]::Round((($_.Group | Measure-Object CPU -Sum).Sum),1); id=$_.Group[0].Id; t=$_.Group[0].MainWindowTitle } }`, 30000);
    const list = arr(j).sort((a, b) => (sort_by === 'cpu' ? b.cpu - a.cpu : b.m - a.m)).slice(0, Math.min(60, top || 20));
    return { ok: true, text: '| Programa | Procesos | Memoria | CPU (s) | PID | Ventana |\n|---|---|---|---|---|---|\n' + list.map((p) => `| ${p.n} | ${p.c} | ${fmtB(p.m)} | ${p.cpu} | ${p.id} | ${(p.t || '').slice(0, 40)} |`).join('\n') };
  };
  tools.kill_process = async ({ name, pid }) => {
    const what = pid ? 'PID ' + pid : name;
    if (!what) return { ok: false, text: 'Indica name o pid.' };
    if (/^(explorer|csrss|winlogon|lsass|services|svchost|system|wininit|smss|dwm)$/i.test(String(name || '').replace(/\.exe$/i, ''))) return { ok: false, text: 'Kitsu no cierra procesos del sistema.' };
    if (!(await confirm({ kind: 'command', title: 'Cerrar programa', detail: what + '\nLo que no esté guardado en ese programa se perderá.' }))) return { ok: false, text: 'El usuario no autorizó cerrarlo.' };
    const r = await ps(pid ? `Stop-Process -Id ${parseInt(pid, 10)} -Force; 'ok'` : `Stop-Process -Name '${String(name).replace(/\.exe$/i, '').replace(/'/g, '')}' -Force; 'ok'`);
    return { ok: /ok/.test(r.out), text: /ok/.test(r.out) ? 'Cerrado: ' + what : 'No pude cerrarlo: ' + r.err.slice(0, 200) };
  };


  // ---- Traducir archivos del PC ----
  tools.translate_file = async ({ path: p, language = 'Español' }) => {
    if (!hooks.translateFile) return { ok: false, text: 'El traductor no está disponible en este modo.' };
    const abs = expandPath(p); if (!fs.existsSync(abs)) return { ok: false, text: 'No existe: ' + abs };
    emit({ type: 'note', text: `🌍 Traduciendo ${path.basename(abs)} al ${language}…` });
    try { const out = await hooks.translateFile(abs, language); return { ok: true, text: `Traducido al ${language} conservando el diseño. Nuevo archivo: ${out} (el original no se tocó).` }; }
    catch (e) { return { ok: false, text: 'No pude traducirlo: ' + e.message }; }
  };

  // ---- Programas y runtimes con winget ----
  const ALIAS = { directx: ['Microsoft.DirectX'], vcredist: ['Microsoft.VCRedist.2015+.x64', 'Microsoft.VCRedist.2015+.x86'], 'vc++': ['Microsoft.VCRedist.2015+.x64', 'Microsoft.VCRedist.2015+.x86'],
    java: ['EclipseAdoptium.Temurin.21.JRE'], java8: ['EclipseAdoptium.Temurin.8.JRE'], java17: ['EclipseAdoptium.Temurin.17.JRE'], jdk: ['EclipseAdoptium.Temurin.21.JDK'],
    dotnet: ['Microsoft.DotNet.Runtime.8'], 'dotnet-desktop': ['Microsoft.DotNet.DesktopRuntime.8'], xna: ['Microsoft.XNARedist'], vulkan: ['KhronosGroup.VulkanRT'],
    '7zip': ['7zip.7zip'], python: ['Python.Python.3.12'], git: ['Git.Git'], node: ['OpenJS.NodeJS.LTS'], openal: ['CreativeTechnology.OpenAL'], physx: ['Nvidia.PhysX'] };
  tools.software = async ({ action = 'search', name = '' }) => {
    if (!IS_WIN) return { ok: false, text: 'Solo en Windows.' };
    const key = String(name || '').toLowerCase().trim();
    const ids = ALIAS[key] || (name ? [name] : []);
    const wg = (args, ms) => ps(`winget ${args} --accept-source-agreements --disable-interactivity 2>&1 | Out-String -Width 200`, ms);
    if (action === 'list-upgrades') { const r = await wg('upgrade', 90000); return { ok: true, text: clip(scrub(r.out), 8000) }; }
    if (action === 'search') { const r = await wg(`search "${String(name).replace(/"/g, '')}"`, 60000); return { ok: true, text: clip(scrub(r.out), 6000) + (ALIAS[key] ? `\nAlias de Kitsu para "${key}": ${ALIAS[key].join(', ')}` : '') }; }
    if (action === 'install' || action === 'upgrade') {
      if (!ids.length) return { ok: false, text: 'Dime qué programa.' };
      if (!(await confirm({ kind: 'install', title: (action === 'install' ? 'Instalar ' : 'Actualizar ') + name, detail: 'winget ' + action + ' ' + ids.join(' + ') + '\nWindows puede pedir permiso de administrador.' }))) return { ok: false, text: 'El usuario no autorizó la instalación.' };
      const outs = [];
      for (const id of ids) { emit({ type: 'note', text: `📦 ${action === 'install' ? 'Instalando' : 'Actualizando'} ${id}…` }); const r = await wg(`${action} --id "${id}" -e --silent --accept-package-agreements`, 20 * 60000); outs.push(`${id}: ${/Successfully|correctamente|instalado|No available upgrade|already installed|ya está instalado/i.test(r.out) ? '✔' : '⚠'}\n` + clip(scrub(r.out).split('\n').filter((l) => l.trim() && !/^[\s\-\\|/]+$|█|▒/.test(l)).slice(-6).join('\n'), 1200)); }
      return { ok: true, text: outs.join('\n\n') };
    }
    return { ok: false, text: 'Acción no válida (search, install, upgrade, list-upgrades).' };
  };

  // ---- Imágenes: el modelo con visión mira fotos y la pantalla ----
  const IMG_RE = /\.(png|jpe?g|webp|gif|bmp)$/i;
  const look = async (b64, question, where) => {
    if (!hooks.vision) return { ok: false, text: 'La visión no está disponible en este modo.' };
    const d = await hooks.vision([b64], question || 'Describe lo que se ve.');
    emit({ type: 'note', text: d.ok ? `👁 ${where} analizada con ${d.model}` : '👁 Sin modelo de visión' });
    return { ok: d.ok, text: d.ok ? `Lo que ve ${d.model} en ${where} (descripción del modelo de visión; no añadas detalles que no estén aquí):\n${d.text}` : d.text };
  };
  tools.view_image = async ({ path: p, question = '' }) => {
    const abs = expandPath(p);
    if (!fs.existsSync(abs)) return { ok: false, text: 'No existe: ' + abs };
    if (!IMG_RE.test(abs)) return { ok: false, text: 'No es una imagen compatible (png, jpg, webp, gif, bmp): ' + abs };
    const st = fs.statSync(abs); if (st.size > 25 * 1024 * 1024) return { ok: false, text: 'La imagen es demasiado grande (' + fmtB(st.size) + ').' };
    return look(fs.readFileSync(abs).toString('base64'), question, abs);
  };
  tools.screenshot = async ({ question = '', save_to = '' }) => {
    if (!IS_WIN) return { ok: false, text: 'La captura de pantalla solo está disponible en Windows.' };
    const tmp = path.join(os.tmpdir(), 'kitsu-captura-' + Date.now() + '.png');
    emit({ type: 'note', text: '📸 Capturando tu pantalla…' });
    // Oculta la ventana de Kitsu un instante si el host lo permite, para no salir en la foto
    if (hooks.beforeShot) { try { await hooks.beforeShot(); } catch (e) {} }
    const r = await ps(`Add-Type -AssemblyName System.Windows.Forms,System.Drawing; Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class KDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }' -ErrorAction SilentlyContinue; [KDpi]::SetProcessDPIAware() | Out-Null; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height; $g = [System.Drawing.Graphics]::FromImage($bmp); $g.CopyFromScreen($b.Left, $b.Top, 0, 0, $bmp.Size); $bmp.Save('${tmp.replace(/'/g, "''")}', [System.Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose(); "$($b.Width)x$($b.Height)"`, 30000);
    if (hooks.afterShot) { try { await hooks.afterShot(); } catch (e) {} }
    if (!fs.existsSync(tmp)) return { ok: false, text: 'No pude capturar la pantalla: ' + scrub(r.err || r.out || '').slice(0, 300) };
    let saved = '';
    if (save_to) { try { let dst = expandPath(save_to); if (fs.existsSync(dst) && fs.statSync(dst).isDirectory()) dst = path.join(dst, 'Captura ' + new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-') + '.png'); fs.copyFileSync(tmp, dst); saved = '\nGuardada en: ' + dst; } catch (e) { saved = '\nNo pude guardarla: ' + e.message; } }
    const res = await look(fs.readFileSync(tmp).toString('base64'), question || 'Describe qué hay en la pantalla: ventanas y programas abiertos, textos y mensajes de error visibles.', 'tu pantalla (' + String(r.out).trim() + ')');
    try { fs.unlinkSync(tmp); } catch (e) {}
    res.text += saved; return res;
  };

  tools.run_powershell = async ({ command, timeout_seconds = 60 }) => {
    const cmd = String(command || '').trim(); if (!cmd) return { ok: false, text: 'Falta el comando.' };
    const pol = classifyCommand(cmd, HOME);
    const parts = cmd.split(/[;|]|&&/).map((x) => x.trim()).filter(Boolean);
    const readOnly = parts.every((x) => READONLY_CMD.test(x) || /^(select|where|sort|format|measure|out-string|convertto-json|ft|fl|%|\?)/i.test(x)) && pol.routine;
    if (!readOnly && !(await confirm({ kind: 'command', title: 'Ejecutar en tu PC', detail: cmd, reasons: pol.reasons.length ? pol.reasons : ['hacer cambios en tu PC'] }))) return { ok: false, text: 'El usuario no autorizó el comando.', command: cmd, exitCode: null };
    emit({ type: 'cmd-start', command: 'PS> ' + cmd });
    const t0 = Date.now();
    const r = await ps(cmd + ' 2>&1 | Out-String -Width 220', Math.min(600, Math.max(5, +timeout_seconds || 60)) * 1000);
    const out = scrub((r.out || '') + (r.err || '')).trim();
    emit({ type: 'cmd-output', data: out + '\n' }); emit({ type: 'cmd-end', command: cmd, exitCode: r.code, ms: Date.now() - t0 });
    return { ok: r.code === 0, exitCode: r.code, command: cmd, ms: Date.now() - t0, output: out, text: `PS> ${cmd}\n${clip(out, 12000) || '(sin salida)'}\n[código de salida ${r.code}]` };
  };

  const defs = { ...DEFS };
  if (hooks.web) { Object.assign(tools, hooks.web); defs.web_search = ['Search the internet for guides, docs or current information.', S({ query: str('Query') }, ['query'])]; defs.fetch_url = ['Read a web page as text.', S({ url: str('URL') }, ['url'])]; }

  const systemPrompt = () => `You are Kitsu, a friendly assistant running 100% locally on the user's own Windows PC, with REAL access to it through tools.
Rules:
- When the user asks about THEIR PC (time, disks, space, files, folders, programs, RAM, CPU, GPU, battery, network, processes…), ALWAYS use the tools to get the real data. Never answer with generic instructions or say you cannot access the PC: you can.
- Images: to know what a picture on the PC shows use view_image; to see the user's screen ("qué ves en mi pantalla", an error on screen) use screenshot. Never guess image contents.
- "What takes most space" → folder_size (it sorts by size). Use list_dir with sort_by=size for files only.
- Internet (if web_search is available): for current facts search, open 1-2 good results with fetch_url and answer only from what they say, citing the URL.
- NEVER invent data: every number, name, path or date in your answer must come from a tool result in this conversation. If a tool failed or returned nothing, say so.
- Translation of a file on the PC → translate_file (it keeps the layout and never touches the original).
- Programs and runtimes (DirectX 9-12 extras, Visual C++ 2015-2022, Java, .NET, XNA, Vulkan, PhysX…) → software (search first if unsure of the id).
- GOAL MODE: when the user wants something fixed, optimized or made to work (a game that stutters or won't start, a slow PC, a tool that fails), work like a technician until the goal is reached: 1) diagnose with real data (system_info, processes, disks, run_powershell: Get-WinEvent errors, GPU/driver info, power plan, startup apps, temp/cache sizes), 2) apply ONE change at a time (each change asks permission), 3) verify the effect with a measurement, 4) continue or revert. Typical safe fixes: high-performance power plan (powercfg), closing heavy background apps, clearing shader/DirectX/NVIDIA caches and temp files, installing missing runtimes (vcredist, directx, dotnet, java), updating with winget, disabling unneeded startup items, checking free disk space. Explain every step and result in detail in the final answer.
- Use the minimum tools needed for questions; for goals keep going until verified, then call finish with the answer.
- Reading and listing are free. Changes (write, move, delete, close programs, commands that modify things) ask the user automatically; if they say no, respect it.
- User folders: Escritorio, Descargas, Documentos, Imágenes, Vídeos, Música are under ${HOME}.
- In finish.summary write the final answer for the user in the user's language (see LANGUAGE), clear and well formatted in Markdown (use tables for lists of disks/files/programs), with the real numbers you obtained. Put in verification only the tools you really used.
Now: ${new Date().toLocaleString('es-ES')} (${new Date().toLocaleDateString('en-US', { weekday: 'long' })}) · user ${os.userInfo().username} · PC ${os.hostname()}.`;

  return {
    root: HOME, tools, defs, systemPrompt, isGit: false, ghExe: '',
    profile: () => ({ root: HOME, name: 'PC', kinds: ['PC'], scripts: {}, files: 0, git: false }),
    tree: () => '', sessionDiff: () => '', changedFiles: () => [], cancel() {}, resetCancel() {}, busy: () => false
  };
}

module.exports = { createPcWorkspace, DEFS, expandPath };
