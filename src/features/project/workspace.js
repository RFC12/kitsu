// Herramientas del modo Proyecto: lo que el modelo local puede hacer dentro de la carpeta elegida.
// Cada herramienta devuelve al modelo su resultado REAL (texto), y a la interfaz un evento.
// Sin Electron: este módulo funciona igual en Node (pruebas) que dentro de Kitsu.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn, spawnSync } = require('child_process');
const D = require('./diff');

const IS_WIN = process.platform === 'win32';
const SKIP_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', 'out', '.next', '.nuxt', '__pycache__', '.venv', 'venv', 'env', 'target', 'coverage', '.idea', '.vs', 'bin', 'obj', '.gradle', '.dart_tool', 'Pods', '.cache', '.parcel-cache', '.turbo', 'vendor']);
const BINARY_EXT = /\.(png|jpe?g|gif|webp|ico|bmp|tiff?|psd|mp[34]|wav|ogg|flac|avi|mkv|mov|zip|7z|rar|gz|tgz|xz|bz2|exe|dll|so|dylib|pdb|bin|iso|class|jar|pyc|o|a|lib|woff2?|ttf|otf|eot|pdf|docx?|xlsx?|pptx?|sqlite|db|lock)$/i;
const MAX_OUT = 12000;

// ---------- Credenciales fuera de los mensajes del modelo ----------
const SECRET_RES = [
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g, /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, /\bsk-(?:proj-|ant-)?[A-Za-z0-9_-]{20,}\b/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/g, /\bAKIA[0-9A-Z]{16}\b/g, /\bAIza[0-9A-Za-z_-]{30,}\b/g, /\bglpat-[A-Za-z0-9_-]{20,}\b/g,
  /(https?:\/\/)[^\s:@/]+:[^\s@/]+@/g,
  /((?:token|password|passwd|secret|api[_-]?key|authorization)\s*[=:]\s*["']?)[^\s"']{6,}/gi
];
function scrub(text) {
  let t = String(text == null ? '' : text);
  for (const re of SECRET_RES) t = t.replace(re, (m, g1) => (g1 && /^(https?:\/\/|token|password|passwd|secret|api|authorization)/i.test(g1) ? g1 + '[oculto]' : '[oculto]'));
  return t;
}
function clip(text, max = MAX_OUT) {
  const t = String(text || '');
  if (t.length <= max) return t;
  const head = Math.floor(max * 0.35), tail = max - head;
  return t.slice(0, head) + `\n… [${t.length - max} caracteres omitidos] …\n` + t.slice(-tail);
}

// ---------- Políticas: qué es rutina y qué necesita tu permiso ----------
const DESTRUCTIVE = [
  [/\b(rm|rmdir)\s+(-[a-zA-Z]*[rf]|--recursive|--force)/i, 'borrar archivos o carpetas'],
  [/\b(rd|rmdir)\s+\/s\b/i, 'borrar carpetas'], [/\bdel(ete)?\s+(\/[a-z]\s+)*\/[sqf]\b/i, 'borrar archivos'],
  [/Remove-Item\b/i, 'borrar archivos'], [/\b(erase|format|diskpart|mkfs|fdisk|bcdedit|bcdboot)\b/i, 'tocar discos o el arranque'],
  [/\bgit\s+push\b/i, 'publicar en el repositorio remoto (push)'], [/\bgit\s+reset\s+--hard\b/i, 'descartar cambios (reset --hard)'],
  [/\bgit\s+clean\s+-[a-z]*f/i, 'borrar archivos sin seguimiento (git clean)'], [/\bgit\s+(checkout\s+--\s|restore\b)/i, 'descartar cambios de archivos'],
  [/\bgit\s+branch\s+-D\b/i, 'borrar una rama'], [/\bgit\s+(rebase|filter-branch|filter-repo)\b/i, 'reescribir el historial'],
  [/\bgit\s+stash\s+(drop|clear)\b/i, 'borrar cambios guardados'], [/\bgit\s+remote\s+(add|remove|rm|set-url)\b/i, 'cambiar el remoto'],
  [/\bgh\s+(pr\s+(create|merge|close|edit|comment|review)|issue\s+(create|close|edit|comment|delete)|release|repo\s+(create|delete|edit|rename)|api|secret|auth)\b/i, 'publicar o cambiar algo en GitHub'],
  [/\b(npm|pnpm|yarn)\s+publish\b/i, 'publicar un paquete'], [/\b(twine|cargo)\s+(upload|publish)\b/i, 'publicar un paquete'],
  [/\b(shutdown|restart-computer|stop-computer|logoff)\b/i, 'apagar o reiniciar el PC'], [/\breg(\.exe)?\s+(add|delete|import)\b/i, 'cambiar el registro de Windows'],
  [/\bsc(\.exe)?\s+(delete|config|stop)\b/i, 'cambiar servicios de Windows'], [/\b(curl|wget|iwr|Invoke-WebRequest)\b[^|]*\|\s*(sh|bash|iex|Invoke-Expression|powershell)/i, 'ejecutar código descargado'],
  [/\bInvoke-Expression\b|\biex\s/i, 'ejecutar código dinámico'], [/\b(takeown|icacls|cacls|attrib)\b/i, 'cambiar permisos de archivos'],
  [/\bnpm\s+(un|uninstall|rm)\s+-g\b|\bnpm\s+i(nstall)?\s+-g\b/i, 'instalar o quitar programas globales'],
  [/\b(winget|choco|scoop)\s+(install|uninstall|upgrade)\b/i, 'instalar o desinstalar programas'],
  [/\bdd\s+if=|>\s*\/dev\/sd/i, 'escribir directamente en un disco'], [/\b(kill|taskkill|Stop-Process)\b/i, 'cerrar procesos']
];
function classifyCommand(cmd, root) {
  const reasons = [];
  for (const [re, why] of DESTRUCTIVE) if (re.test(cmd)) reasons.push(why);
  const outside = outsidePaths(cmd, root);
  if (outside.length) reasons.push('usar rutas fuera de la carpeta del proyecto (' + outside.slice(0, 2).join(', ') + ')');
  return { routine: reasons.length === 0, reasons: [...new Set(reasons)] };
}
function outsidePaths(cmd, root) {
  const out = [];
  const R = path.resolve(root).toLowerCase();
  const tokens = String(cmd).match(/"[^"]+"|'[^']+'|\S+/g) || [];
  for (let tk of tokens) {
    tk = tk.replace(/^["']|["']$/g, '');
    let p = null;
    if (/^[a-zA-Z]:[\\/]/.test(tk)) p = tk;
    else if (/^\\\\/.test(tk)) p = tk;
    else if (/^~[\\/]/.test(tk)) p = path.join(os.homedir(), tk.slice(2));
    else if (!IS_WIN && /^\/(?!dev\/null)/.test(tk) && !/^\/[a-z]$/i.test(tk)) p = tk;
    else if (/(^|[\\/])\.\.([\\/]|$)/.test(tk)) p = path.resolve(root, IS_WIN ? tk : tk.replace(/\\/g, '/'));
    if (!p) continue;
    const abs = path.resolve(p).toLowerCase();
    if (abs !== R && !abs.startsWith(R + path.sep.toLowerCase()) && !abs.startsWith(R + '/')) out.push(tk);
  }
  return out;
}

// ---------- Utilidades ----------
function which(cmd) {
  try {
    const r = spawnSync(IS_WIN ? 'where' : 'which', [cmd], { encoding: 'utf8', windowsHide: true, timeout: 4000 });
    if (r.status === 0) return String(r.stdout).split(/\r?\n/).find(Boolean) || '';
  } catch (e) {}
  return '';
}
function killTree(child) {
  if (!child || child.exitCode !== null || child.killed && child.exitCode !== null) return;
  try {
    if (IS_WIN) spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 5000 });
    else { try { process.kill(-child.pid, 'SIGKILL'); } catch (e) { child.kill('SIGKILL'); } }
  } catch (e) {}
}
function isBinaryBuf(buf) { const n = Math.min(buf.length, 4000); for (let i = 0; i < n; i++) if (buf[i] === 0) return true; return false; }
function globToRe(glob) {
  let g = String(glob).replace(/\\/g, '/');
  let re = '';
  for (let i = 0; i < g.length; i++) {
    const c = g[i];
    if (c === '*') { if (g[i + 1] === '*') { re += '.*'; i++; if (g[i + 1] === '/') i++; } else re += '[^/]*'; }
    else if (c === '?') re += '[^/]';
    else if ('.+^${}()|[]'.includes(c)) re += '\\' + c;
    else re += c;
  }
  return new RegExp((g.includes('/') ? '^' : '(^|/)') + re + '$', 'i');
}

function createWorkspace(rootDir, hooks = {}) {
  try { require('../envpath').refreshPath(); } catch (e) {}   // detecta Git/gh/Node recién instalados
  // hooks: confirm({title, detail, kind}) -> Promise<bool>, onEvent(ev), env (extra), nodeShim (dir)
  const root = path.resolve(rootDir);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) throw new Error('La carpeta no existe: ' + root);
  const emit = (ev) => { try { hooks.onEvent && hooks.onEvent(ev); } catch (e) {} };
  const originals = new Map();   // archivo relativo -> contenido original (null = no existía) para el diff
  let active = null;             // proceso en marcha (para Detener)
  let cancelled = false;
  const gitExe = which('git');
  const ghExe = which('gh');
  const isGit = !!gitExe && fs.existsSync(path.join(root, '.git'));

  const rel = (abs) => path.relative(root, abs).split(path.sep).join('/') || '.';
  function inside(abs) { const r = path.relative(root, abs); return !r || (!r.startsWith('..') && !path.isAbsolute(r)); }
  async function resolvePath(p, why) {
    if (!p || typeof p !== 'string') throw new Error('Falta la ruta.');
    const abs = path.resolve(root, p.replace(/^["']|["']$/g, ''));
    let real = abs;
    try { real = fs.realpathSync(abs); } catch (e) { try { real = path.join(fs.realpathSync(path.dirname(abs)), path.basename(abs)); } catch (e2) {} }
    if (!inside(abs) || !inside(real)) {
      const ok = hooks.confirm ? await hooks.confirm({ kind: 'outside', title: 'Acceso fuera del proyecto', detail: why + ': ' + abs }) : false;
      if (!ok) throw new Error('Permiso denegado: ' + abs + ' está fuera de la carpeta del proyecto.');
    }
    return abs;
  }
  function remember(abs) {
    const k = rel(abs);
    if (originals.has(k)) return;
    try { originals.set(k, fs.readFileSync(abs, 'utf8')); } catch (e) { originals.set(k, null); }
  }

  // ---- Listado de archivos (respeta .gitignore si hay Git) ----
  let fileCache = null, fileCacheAt = 0;
  function listFiles(limit = 20000) {
    if (fileCache && Date.now() - fileCacheAt < 4000) return fileCache;
    let files = [];
    if (isGit) {
      const r = spawnSync(gitExe, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 20000 });
      if (r.status === 0) files = String(r.stdout).split('\0').filter(Boolean).filter((f) => fs.existsSync(path.join(root, f)));
    }
    if (!files.length) {
      const walk = (dir, depth) => {
        if (files.length >= limit || depth > 25) return;
        let ents = []; try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
        for (const e of ents) {
          if (e.name.startsWith('.') && e.name !== '.github' && e.name !== '.env.example' && e.isDirectory()) continue;
          const abs = path.join(dir, e.name);
          if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) walk(abs, depth + 1); }
          else if (e.isFile()) files.push(rel(abs));
          if (files.length >= limit) return;
        }
      };
      walk(root, 0);
    }
    fileCache = files.sort(); fileCacheAt = Date.now();
    return fileCache;
  }
  const invalidate = () => { fileCache = null; };

  // ---- Perfil del proyecto (para el prompt y la interfaz) ----
  function profile() {
    const p = { root, name: path.basename(root), git: isGit, gh: !!ghExe, branch: '', scripts: {}, kinds: [], testCmd: '' };
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
      p.kinds.push('Node.js'); p.scripts = pkg.scripts || {};
      const pm = fs.existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(root, 'yarn.lock')) ? 'yarn' : 'npm';
      p.pm = pm;
      if (p.scripts.test && !/no test specified/.test(p.scripts.test)) p.testCmd = pm + (pm === 'npm' ? ' test' : ' test');
    } catch (e) {}
    const has = (f) => fs.existsSync(path.join(root, f));
    if (has('pyproject.toml') || has('requirements.txt') || has('setup.py')) { p.kinds.push('Python'); if (!p.testCmd) p.testCmd = 'python -m pytest -q'; }
    if (has('Cargo.toml')) { p.kinds.push('Rust'); if (!p.testCmd) p.testCmd = 'cargo test'; }
    if (has('go.mod')) { p.kinds.push('Go'); if (!p.testCmd) p.testCmd = 'go test ./...'; }
    try { if (fs.readdirSync(root).some((f) => /\.(sln|csproj)$/.test(f))) { p.kinds.push('.NET'); if (!p.testCmd) p.testCmd = 'dotnet test'; } } catch (e) {}
    if (has('pom.xml')) { p.kinds.push('Java (Maven)'); if (!p.testCmd) p.testCmd = 'mvn -q test'; }
    if (has('build.gradle') || has('build.gradle.kts')) { p.kinds.push('Java/Kotlin (Gradle)'); if (!p.testCmd) p.testCmd = IS_WIN ? 'gradlew.bat test' : './gradlew test'; }
    if (isGit) { const r = spawnSync(gitExe, ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 5000 }); p.branch = String(r.stdout || '').trim(); }
    p.files = listFiles().length;
    return p;
  }
  function tree(max = 160) {
    const files = listFiles();
    const shown = files.slice(0, max);
    return shown.join('\n') + (files.length > max ? `\n… y ${files.length - max} archivos más (usa find_files / search_code)` : '');
  }

  // ---------- Herramientas ----------
  const tools = {};

  tools.list_dir = async ({ path: p = '.', depth = 2 }) => {
    const abs = await resolvePath(p, 'Listar');
    const base = rel(abs) === '.' ? '' : rel(abs) + '/';
    const files = listFiles().filter((f) => f.startsWith(base));
    const set = new Set();
    for (const f of files) {
      const parts = f.slice(base.length).split('/');
      for (let i = 1; i <= Math.min(parts.length, Math.max(1, Math.min(6, depth))); i++) set.add(parts.slice(0, i).join('/') + (i < parts.length ? '/' : ''));
    }
    const list = [...set].sort();
    return { ok: true, text: list.length ? clip(list.slice(0, 400).join('\n') + (list.length > 400 ? `\n… (${list.length - 400} más)` : ''), 9000) : '(vacío)' };
  };

  tools.find_files = async ({ pattern }) => {
    if (!pattern) throw new Error('Falta "pattern" (p. ej. "*.test.js" o "cart").');
    const pat = String(pattern);
    const re = /[*?]/.test(pat) ? globToRe(pat) : null;
    const low = pat.toLowerCase();
    const hits = listFiles().filter((f) => (re ? re.test(f) : f.toLowerCase().includes(low)));
    return { ok: true, text: hits.length ? hits.slice(0, 200).join('\n') + (hits.length > 200 ? `\n… (${hits.length - 200} más)` : '') : 'Ningún archivo coincide con "' + pat + '".' };
  };

  tools.search_code = async ({ query, regex = false, glob = '', ignore_case = true, max_results = 60 }) => {
    if (!query) throw new Error('Falta "query".');
    const max = Math.min(200, Math.max(1, +max_results || 60));
    let re;
    try { re = new RegExp(regex ? query : String(query).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), ignore_case ? 'i' : ''); }
    catch (e) { throw new Error('Expresión regular no válida: ' + e.message); }
    const g = glob ? globToRe(glob) : null;
    const out = []; let filesHit = 0;
    for (const f of listFiles()) {
      if (out.length >= max) break;
      if (g && !g.test(f)) continue;
      if (BINARY_EXT.test(f)) continue;
      const abs = path.join(root, f);
      let buf; try { const st = fs.statSync(abs); if (st.size > 1.5e6) continue; buf = fs.readFileSync(abs); } catch (e) { continue; }
      if (isBinaryBuf(buf)) continue;
      const lines = buf.toString('utf8').split(/\r?\n/);
      let hit = false;
      for (let i = 0; i < lines.length && out.length < max; i++) {
        if (re.test(lines[i])) { out.push(`${f}:${i + 1}: ${lines[i].trim().slice(0, 220)}`); hit = true; }
      }
      if (hit) filesHit++;
    }
    return { ok: true, text: out.length ? out.join('\n') + (out.length >= max ? `\n… (límite de ${max} resultados; afina la búsqueda)` : '') + `\n[${out.length} coincidencias en ${filesHit} archivos]` : 'Sin coincidencias para "' + query + '".' };
  };

  tools.read_file = async ({ path: p, start_line = 1, end_line = 0 }) => {
    const abs = await resolvePath(p, 'Leer');
    if (!fs.existsSync(abs)) throw new Error('No existe: ' + p + '. Usa find_files para localizarlo.');
    const st = fs.statSync(abs);
    if (st.isDirectory()) return tools.list_dir({ path: p, depth: 1 });
    if (st.size > 4e6) throw new Error('Archivo demasiado grande (' + Math.round(st.size / 1e6) + ' MB). Usa search_code.');
    const buf = fs.readFileSync(abs);
    if (isBinaryBuf(buf)) return { ok: true, text: '(archivo binario de ' + st.size + ' bytes; no se muestra)' };
    const lines = buf.toString('utf8').split(/\r?\n/);
    const s = Math.max(1, parseInt(start_line, 10) || 1);
    let e = parseInt(end_line, 10) || 0;
    if (!e || e < s) e = s + 249;
    e = Math.min(lines.length, e, s + 499);
    const body = lines.slice(s - 1, e).map((l, i) => String(s + i).padStart(5) + '  ' + l).join('\n');
    const more = e < lines.length ? `\n[líneas ${s}-${e} de ${lines.length}. Pide start_line=${e + 1} para seguir]` : `\n[fin del archivo: ${lines.length} líneas]`;
    return { ok: true, text: clip(body, 30000) + more, file: rel(abs) };
  };

  tools.write_file = async ({ path: p, content }) => {
    if (typeof content !== 'string') throw new Error('Falta "content" (texto completo del archivo).');
    const abs = await resolvePath(p, 'Escribir');
    remember(abs);
    const existed = fs.existsSync(abs);
    const before = existed ? fs.readFileSync(abs, 'utf8') : null;
    let text = content;
    if (before && /\r\n/.test(before) && !/\r\n/.test(text)) text = text.replace(/\n/g, '\r\n');
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text, 'utf8');
    invalidate();
    const diff = D.unified(before, text, rel(abs));
    const st = D.stats(diff);
    emit({ type: 'edit', file: rel(abs), diff, add: st.add, del: st.del, created: !existed });
    return { ok: true, text: (existed ? 'Archivo reescrito: ' : 'Archivo creado: ') + rel(abs) + ` (+${st.add} −${st.del})`, file: rel(abs) };
  };

  // Reemplazo exacto de un fragmento (como str_replace de Codebuff/Claude): el método más fiable para modelos pequeños.
  tools.str_replace = async ({ path: p, old_string, new_string, replace_all = false }) => {
    const abs = await resolvePath(p, 'Editar');
    if (!fs.existsSync(abs)) throw new Error('El archivo no existe: ' + p + '. Para crearlo usa write_file.');
    if (typeof old_string !== 'string' || !old_string) throw new Error('"old_string" vacío. Copia EXACTAMENTE el texto a cambiar (léelo antes con read_file).');
    if (typeof new_string !== 'string') throw new Error('Falta "new_string".');
    const before = fs.readFileSync(abs, 'utf8');
    const crlf = /\r\n/.test(before);
    const cur = before.replace(/\r\n/g, '\n');
    // Si el modelo copió los números de línea de read_file ("   12  código"), se los quitamos.
    const stripNums = (s) => { const ls = s.split('\n'); return ls.length && ls.every((l) => /^ *\d+ {2}/.test(l)) ? ls.map((l) => l.replace(/^ *\d+ {2}/, '')).join('\n') : s; };
    let oldS = stripNums(old_string.replace(/\r\n/g, '\n'));
    const newS = stripNums(new_string.replace(/\r\n/g, '\n'));
    if (oldS === newS) throw new Error('old_string y new_string son idénticos: no cambia nada. Si el archivo ya tiene lo que quieres, esta edición está hecha.');
    let count = cur.split(oldS).length - 1;
    let target = oldS;
    if (count === 0) {
      // Tolerancia: espacios al final de línea y sangría distinta
      const norm = (s) => s.split('\n').map((l) => l.trimEnd()).join('\n');
      const ncur = norm(cur), nold = norm(oldS);
      if (ncur.split(nold).length - 1 === 1) {
        const idx = ncur.indexOf(nold);
        const startLine = ncur.slice(0, idx).split('\n').length - 1;
        const n = nold.split('\n').length;
        target = cur.split('\n').slice(startLine, startLine + n).join('\n');
        count = cur.split(target).length - 1;
      } else {
        const strip = (s) => s.split('\n').map((l) => l.trim()).join('\n');
        const scur = cur.split('\n'), sold = strip(oldS).split('\n');
        const found = [];
        for (let i = 0; i + sold.length <= scur.length; i++) if (sold.every((l, j) => scur[i + j].trim() === l)) found.push(i);
        if (found.length === 1) {
          const orig = scur.slice(found[0], found[0] + sold.length);
          const ind = (orig[0].match(/^\s*/) || [''])[0], oind = (oldS.split('\n')[0].match(/^\s*/) || [''])[0];
          target = orig.join('\n');
          const reind = newS.split('\n').map((l) => (l.startsWith(oind) ? ind + l.slice(oind.length) : l)).join('\n');
          count = 1;
          return finishReplace(abs, before, crlf, cur.replace(target, () => reind));
        }
      }
    }
    if (count === 0) {
      const first = oldS.split('\n').find((l) => l.trim().length > 3) || oldS;
      const near = cur.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => l.includes(first.trim().slice(0, 30))).slice(0, 3);
      throw new Error('No encontré old_string en ' + rel(abs) + '. Debe coincidir exactamente (espacios incluidos).' + (near.length ? ' Líneas parecidas: ' + near.map(([n, l]) => n + ': ' + l.trim().slice(0, 100)).join(' | ') : ' Vuelve a leer el archivo con read_file.'));
    }
    if (count > 1 && !replace_all) throw new Error('old_string aparece ' + count + ' veces en ' + rel(abs) + '. Incluye más líneas de contexto para que sea único, o usa replace_all=true.');
    const after = replace_all ? cur.split(target).join(newS) : cur.replace(target, () => newS);
    return finishReplace(abs, before, crlf, after);
  };
  function finishReplace(abs, before, crlf, afterLf) {
    remember(abs);
    const after = crlf ? afterLf.replace(/\n/g, '\r\n') : afterLf;
    fs.writeFileSync(abs, after, 'utf8');
    invalidate();
    const diff = D.unified(before, after, rel(abs));
    const st = D.stats(diff);
    emit({ type: 'edit', file: rel(abs), diff, add: st.add, del: st.del });
    return { ok: true, text: 'Editado ' + rel(abs) + ` (+${st.add} −${st.del}):\n` + clip(diff.split('\n').slice(2).join('\n'), 2500), file: rel(abs) };
  }

  tools.apply_patch = async ({ patch }) => {
    if (!patch || typeof patch !== 'string') throw new Error('Falta "patch" (diff unificado).');
    const files = D.parsePatch(patch);
    if (!files.length) throw new Error('El parche no tiene el formato unificado (--- a/archivo, +++ b/archivo, @@ ... @@).');
    const done = [];
    for (const f of files) {
      const target = f.to && f.to !== '/dev/null' ? f.to : f.from;
      const abs = await resolvePath(target, 'Aplicar parche');
      if (f.to === '/dev/null') {
        const ok = hooks.confirm ? await hooks.confirm({ kind: 'delete', title: 'Borrar archivo', detail: rel(abs) }) : false;
        if (!ok) throw new Error('No se borró ' + rel(abs) + ': permiso denegado.');
        remember(abs); fs.unlinkSync(abs); invalidate(); emit({ type: 'edit', file: rel(abs), diff: D.unified(originals.get(rel(abs)), null, rel(abs)), deleted: true }); done.push('borrado ' + rel(abs)); continue;
      }
      const before = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
      const after = D.applyHunks(before, f.hunks);
      remember(abs);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, after, 'utf8');
      const diff = D.unified(before || null, after, rel(abs)); const st = D.stats(diff);
      emit({ type: 'edit', file: rel(abs), diff, add: st.add, del: st.del });
      done.push(rel(abs) + ` (+${st.add} −${st.del})`);
    }
    invalidate();
    return { ok: true, text: 'Parche aplicado: ' + done.join(', ') };
  };

  tools.delete_file = async ({ path: p }) => {
    const abs = await resolvePath(p, 'Borrar');
    if (!fs.existsSync(abs)) throw new Error('No existe: ' + p);
    const ok = hooks.confirm ? await hooks.confirm({ kind: 'delete', title: 'Borrar archivo', detail: rel(abs) }) : false;
    if (!ok) throw new Error('Permiso denegado para borrar ' + rel(abs));
    if (fs.statSync(abs).isDirectory()) throw new Error('Es una carpeta; bórrala con run_command si de verdad hace falta.');
    remember(abs); fs.unlinkSync(abs); invalidate();
    emit({ type: 'edit', file: rel(abs), diff: D.unified(originals.get(rel(abs)), null, rel(abs)), deleted: true });
    return { ok: true, text: 'Borrado ' + rel(abs) };
  };

  // Diff de todo lo que cambió en esta tarea (o git diff si hay Git)
  function sessionDiff() {
    const parts = [];
    for (const [f, orig] of originals) {
      const abs = path.join(root, f);
      const now = fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : null;
      const d = D.unified(orig, now, f);
      if (d) parts.push(d);
    }
    return parts.join('');
  }
  tools.git_diff = async ({ staged = false, path: p = '' } = {}) => {
    let text = '';
    if (isGit) {
      const args = ['-c', 'core.quotepath=off', 'diff', '--no-color'];
      if (staged) args.push('--cached');
      if (p) args.push('--', p);
      const r = spawnSync(gitExe, args, { cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 32 * 1024 * 1024, timeout: 20000 });
      text = String(r.stdout || '');
      const un = spawnSync(gitExe, ['ls-files', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 10000 });
      const news = String(un.stdout || '').split(/\r?\n/).filter(Boolean).filter((f) => originals.has(f));
      for (const f of news) text += D.unified(null, fs.readFileSync(path.join(root, f), 'utf8'), f);
    } else text = sessionDiff();
    return { ok: true, text: text ? clip(scrub(text), 20000) : 'Sin cambios.' + (isGit ? '' : ' (sin Git: muestro solo lo que cambió en esta tarea)'), diff: text };
  };

  tools.git_status = async () => {
    if (!isGit) return { ok: true, text: gitExe ? 'Esta carpeta no es un repositorio Git.' : 'Git no está instalado en este PC.' };
    const r = spawnSync(gitExe, ['status', '--short', '--branch'], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 15000 });
    return { ok: true, text: String(r.stdout || r.stderr || '').trim() || 'Limpio.' };
  };

  // ---- Terminal: ejecuta comandos del proyecto con su salida real ----
  tools.run_command = async ({ command, timeout_seconds = 180 }) => {
    if (!command || typeof command !== 'string') throw new Error('Falta "command".');
    const cmd = command.trim();
    const pol = classifyCommand(cmd, root);
    if (!pol.routine) {
      const ok = hooks.confirm ? await hooks.confirm({ kind: 'command', title: 'Confirmar comando', detail: cmd, reasons: pol.reasons }) : false;
      if (!ok) return { ok: false, text: 'El usuario NO autorizó este comando (' + pol.reasons.join('; ') + '). Busca otra forma o termina explicando qué haría falta.', exitCode: null, command: cmd };
    }
    return execShell(cmd, Math.min(1800, Math.max(5, +timeout_seconds || 180)));
  };

  function shellEnv() {
    const env = { ...process.env, ...(hooks.env || {}) };
    env.GIT_TERMINAL_PROMPT = '0'; env.GH_PROMPT_DISABLED = '1'; env.GIT_PAGER = 'cat'; env.PAGER = 'cat';
    env.NO_COLOR = '1'; env.FORCE_COLOR = '0'; env.CI = env.CI || '1'; env.PYTHONIOENCODING = 'utf-8'; env.PYTHONUNBUFFERED = '1';
    delete env.ELECTRON_RUN_AS_NODE;
    if (hooks.nodeShim) env.PATH = hooks.nodeShim + path.delimiter + (env.PATH || env.Path || '');
    return env;
  }
  function execShell(cmd, timeoutS, opts = {}) {
    return new Promise((resolve) => {
      const started = Date.now();
      emit({ type: 'cmd-start', command: cmd, quiet: !!opts.quiet });
      let child;
      try {
        child = IS_WIN
          ? spawn(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', 'chcp 65001>nul & ' + cmd], { cwd: root, env: shellEnv(), windowsHide: true, windowsVerbatimArguments: true })
          : spawn('/bin/bash', ['-lc', cmd], { cwd: root, env: shellEnv(), detached: true });
      } catch (e) { resolve({ ok: false, text: 'No pude ejecutar: ' + e.message, exitCode: -1, command: cmd }); return; }
      active = child;
      let out = '', timedOut = false;
      const onData = (d) => { const s = d.toString('utf8'); out += s; if (out.length > 4e6) out = out.slice(-2e6); if (!opts.quiet) emit({ type: 'cmd-output', data: scrub(s) }); };
      child.stdout.on('data', onData); child.stderr.on('data', onData);
      const timer = setTimeout(() => { timedOut = true; killTree(child); }, timeoutS * 1000);
      child.on('error', (e) => { out += '\n' + e.message; });
      child.on('close', (code) => {
        clearTimeout(timer); if (active === child) active = null;
        const ms = Date.now() - started;
        const exitCode = cancelled ? null : (timedOut ? null : code);
        emit({ type: 'cmd-end', command: cmd, exitCode, ms, timedOut, cancelled, quiet: !!opts.quiet });
        invalidate();
        const clean = scrub(out.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, ''));
        const note = cancelled ? '\n[detenido por el usuario]' : timedOut ? `\n[se agotó el tiempo de ${timeoutS}s y se detuvo]` : '';
        resolve({ ok: !cancelled && !timedOut && code === 0, exitCode, ms, command: cmd, output: clean,
          text: `$ ${cmd}\n${clip(clean.trim(), 10000) || '(sin salida)'}${note}\n[código de salida: ${exitCode === null ? 'ninguno' : exitCode} · ${(ms / 1000).toFixed(1)} s]` });
      });
    });
  }

  // ---- Git y GitHub (tu sesión de gh; las credenciales nunca llegan al modelo) ----
  async function git(args, opts = {}) {
    if (!gitExe) return { ok: false, text: 'Git no está instalado en este PC. Instálalo desde el panel GitHub de Kitsu.' };
    if (!isGit && args[0] !== 'init') return { ok: false, text: 'Esta carpeta no es un repositorio Git.' };
    const q = args.map((a) => (/[\s"&|<>^]/.test(a) ? '"' + String(a).replace(/"/g, '\\"') + '"' : a)).join(' ');
    return execShell('git ' + q, opts.timeout || 120, opts);
  }
  async function gh(args, opts = {}) {
    if (!ghExe) return { ok: false, text: 'GitHub CLI (gh) no está instalado. El trabajo local sigue funcionando.' };
    const q = args.map((a) => (/[\s"&|<>^]/.test(a) ? '"' + String(a).replace(/"/g, '\\"') + '"' : a)).join(' ');
    return execShell('gh ' + q, opts.timeout || 90, opts);
  }
  tools.git_branch = async ({ name }) => {
    if (!/^[\w./-]{1,100}$/.test(name || '')) throw new Error('Nombre de rama no válido.');
    return git(['checkout', '-b', name]);
  };
  tools.git_commit = async ({ message, files = [] }) => {
    if (!message) throw new Error('Falta el mensaje del commit.');
    const add = await git(['add', ...(files && files.length ? ['--', ...files] : ['-A'])], { quiet: true });
    if (add.exitCode !== 0) return add;
    return git(['commit', '-m', String(message).slice(0, 2000)]);
  };
  tools.git_push = async ({ remote = 'origin', branch = '' }) => {
    const b = branch || profile().branch;
    const ok = hooks.confirm ? await hooks.confirm({ kind: 'remote', title: 'Publicar en GitHub (push)', detail: `git push ${remote} ${b}` }) : false;
    if (!ok) return { ok: false, text: 'El usuario no autorizó el push.' };
    return git(['push', '-u', remote, b], { timeout: 300 });
  };
  tools.gh_issues = async ({ state = 'open', limit = 20 }) => gh(['issue', 'list', '--state', state, '--limit', String(Math.min(100, limit))], { quiet: true });
  tools.gh_issue_view = async ({ number }) => gh(['issue', 'view', String(parseInt(number, 10)), '--comments'], { quiet: true });
  tools.gh_prs = async ({ state = 'open', limit = 20 }) => gh(['pr', 'list', '--state', state, '--limit', String(Math.min(100, limit))], { quiet: true });
  tools.gh_pr_view = async ({ number }) => gh(['pr', 'view', String(parseInt(number, 10)), '--comments'], { quiet: true });
  tools.gh_pr_create = async ({ title, body = '', base = '', draft = false }) => {
    if (!title) throw new Error('Falta el título del PR.');
    const ok = hooks.confirm ? await hooks.confirm({ kind: 'remote', title: 'Abrir pull request en GitHub', detail: title + (body ? '\n\n' + body.slice(0, 600) : '') }) : false;
    if (!ok) return { ok: false, text: 'El usuario no autorizó abrir el PR.' };
    const args = ['pr', 'create', '--title', title, '--body', body || title];
    if (base) args.push('--base', base);
    if (draft) args.push('--draft');
    return gh(args, { timeout: 180 });
  };

  return {
    root, tools, profile, tree, listFiles, sessionDiff, classifyCommand: (c) => classifyCommand(c, root),
    git, gh, execShell, isGit, gitExe, ghExe,
    changedFiles: () => [...originals.keys()],
    cancel() { cancelled = true; if (active) killTree(active); },
    resetCancel() { cancelled = false; },
    busy: () => !!active
  };
}

module.exports = { createWorkspace, scrub, clip, classifyCommand, which, killTree };
