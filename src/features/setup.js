// Asistente de instalación de Kitsu: detecta qué hay instalado en el equipo, mide discos y componentes,
// y ofrece instalar lo que falta (Ollama, un modelo adecuado, motor de transcripción, Git, GitHub CLI…).
// Se abre solo tras instalar o actualizar Kitsu, y desde el menú cuando quieras.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const hw = require('./project/hw');
const models = require('./project/models');
const { refreshPath } = require('./envpath');

const GB = 1024 ** 3;
const run = (file, args, ms = 15000) => new Promise((res) => {
  let tries = 0;
  const go = () => execFile(file, args, { windowsHide: true, timeout: ms, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' }, (err, out, errOut) => {
    if (err && err.code === 'EBUSY' && tries++ < 8) return setTimeout(go, 900);
    res({ ok: !err, out: String(out || '') + String(errOut || ''), code: err ? (err.code || 1) : 0 });
  });
  go();
});
const where = async (cmd) => { const r = await run('where', [cmd], 6000); return r.ok ? r.out.split(/\r?\n/).find((l) => /\.(exe|cmd|bat)$/i.test(l.trim())) || r.out.split(/\r?\n/)[0] : ''; };

// Discos: unidades (libre/total) + discos físicos (modelo, tipo, bus)
const PS_DISKS = `$ErrorActionPreference='SilentlyContinue'
$o=@{}
$o.drives=@(Get-CimInstance Win32_LogicalDisk | Where-Object { $_.DriveType -in 2,3 } | ForEach-Object { @{ letter=$_.DeviceID; label=$_.VolumeName; fs=$_.FileSystem; size=[int64]$_.Size; free=[int64]$_.FreeSpace; type=$(if($_.DriveType -eq 2){'extraíble'}else{'local'}) } })
$o.disks=@(Get-CimInstance Win32_DiskDrive | ForEach-Object { @{ index=$_.Index; model=$_.Model.Trim(); size=[int64]$_.Size; bus=$_.InterfaceType; media=$_.MediaType; status=$_.Status } })
$map=@{}
foreach($d in Get-CimInstance Win32_DiskDrive){ foreach($p in (Get-CimAssociatedInstance -InputObject $d -ResultClassName Win32_DiskPartition)){ foreach($l in (Get-CimAssociatedInstance -InputObject $p -ResultClassName Win32_LogicalDisk)){ $map[$l.DeviceID]=$d.Index } } }
$o.map=$map
$o.os=(Get-CimInstance Win32_OperatingSystem | ForEach-Object { $_.Caption + ' ' + $_.Version })
$o | ConvertTo-Json -Depth 5 -Compress`;

function diskKind(d) {
  const m = String(d.model || ''), all = m + ' ' + (d.media || '');
  if (/usb/i.test(d.bus) || /removable|extra/i.test(d.media || '')) return 'USB';
  if (/nvme|legend|snv\d|sn\d{3}|\b9[789]0\b|kc3000|\bnv[123]\b|p[345] plus|firecuda 5|mp600|spcc m\.2/i.test(m)) return 'NVMe SSD';
  if (/ssd|solid|cs900|mx500|bx500|8[67]0 evo|a400|uv500/i.test(all)) return 'SSD';
  if (/wdc wd\d|^wd\d|st\d{3,}|hdd|toshiba (dt|mq|hdw)|hitachi|barracuda|ironwolf/i.test(m)) return 'HDD';
  return 'Disco';
}

module.exports = function createSetup(ctx) {
  // ctx: version(), isPackaged(), resourcesDir(), getConfig(), setConfig(p), send(ev), ensureOllama(), ollamaExe(), notify(), userDataDir()
  const emit = (ev) => { try { ctx.send(ev); } catch (e) {} };

  async function disks() {
    if (process.platform !== 'win32') return { drives: [], disks: [], os: os.type() + ' ' + os.release() };
    const enc = Buffer.from(PS_DISKS, 'utf16le').toString('base64');
    const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], 40000);
    try {
      const j = JSON.parse(r.out.slice(r.out.indexOf('{'), r.out.lastIndexOf('}') + 1));
      const map = j.map || {};
      const drives = [].concat(j.drives || []).map((d) => ({ ...d, disk: map[d.letter] }));
      const ds = [].concat(j.disks || []).map((d) => ({ ...d, kind: diskKind(d), drives: drives.filter((x) => x.disk === d.index).map((x) => x.letter) }));
      return { drives, disks: ds, os: j.os || '' };
    } catch (e) { return { drives: [], disks: [], os: '', error: 'No pude leer los discos' }; }
  }

  function recommendModel(h) {
    const vram = h.vram || 0, ram = h.ram.total || 0;
    if (vram >= 15 * GB || (!vram && ram >= 48 * GB)) return { name: 'gpt-oss:20b', size: 14 * GB, why: 'Tu GPU tiene memoria de sobra para un modelo grande con herramientas.' };
    if (vram >= 7 * GB) return { name: 'qwen3-vl:8b-instruct', size: 6.2 * GB, why: 'Todo en uno para tu GPU: chat, imágenes, documentos, traducción y herramientas con un solo modelo siempre cargado.' };
    if (vram >= 4 * GB || ram >= 12 * GB) return { name: 'qwen3:4b', size: 2.5 * GB, why: 'Ligero y con herramientas: va bien en tu equipo.' };
    return { name: 'qwen2.5:1.5b', size: 1 * GB, why: 'Tu equipo tiene poca memoria: un modelo pequeño irá fluido.' };
  }

  let hwCache = null, hwAt = 0;
  // quick: revisión ligera y silenciosa (la usa el asistente cada pocos segundos) que reutiliza
  // las medidas de hardware recientes y solo vuelve a buscar los componentes.
  async function check(opts = {}) {
    const quick = !!opts.quick && hwCache && Date.now() - hwAt < 120000;
    refreshPath();   // ve al instante lo que se acaba de instalar, sin reiniciar Kitsu
    let h, dk;
    if (quick) { [h, dk] = hwCache; h.ram.free = os.freemem(); }
    else {
      emit({ type: 'progress', text: 'Midiendo procesador, memoria y GPU…' });
      [h, dk] = await Promise.all([hw.probe(), disks()]);
      hwCache = [h, dk]; hwAt = Date.now();
      emit({ type: 'progress', text: 'Buscando componentes instalados…' });
    }
    const isWin = process.platform === 'win32';
    const exeDir = path.dirname(process.execPath);
    const kitsu = {
      version: ctx.version(), packaged: ctx.isPackaged(),
      portable: !!process.env.PORTABLE_EXECUTABLE_DIR, installDir: exeDir,
      previous: ctx.getConfig().setupSeenVersion || '',
      firstRun: !ctx.getConfig().setupSeenVersion
    };
    const installDrive = (exeDir.match(/^[A-Za-z]:/) || [''])[0].toUpperCase();

    // --- Ollama ---
    const ollamaExe = ctx.ollamaExe() || await where('ollama');
    let ollamaUp = await models.up();
    if (!ollamaUp && ollamaExe && !quick) { emit({ type: 'progress', text: 'Encendiendo Ollama…' }); ollamaUp = await ctx.ensureOllama(); }
    const inst = ollamaUp ? await models.installed().catch(() => []) : [];
    const ver = ollamaUp ? await models.version() : '';
    const rec = recommendModel(h);
    const mDir = hw.modelsDir();
    const mDrive = (mDir.match(/^[A-Za-z]:/) || [''])[0].toUpperCase();
    const mDriveInfo = dk.drives.find((d) => d.letter.toUpperCase() === mDrive);
    const bestDrive = dk.drives.filter((d) => d.type === 'local').sort((a, b) => b.free - a.free)[0];

    // --- Otras herramientas ---
    const [git, gh, node, python, py, dotnetR, claude] = await Promise.all([where('git'), where('gh'), where('node'), where('python'), where('py'), run('dotnet', ['--list-runtimes'], 8000), where('claude')]);
    const realPython = python && !/WindowsApps/i.test(python) ? python : (py || '');
    const venvPy = path.join(os.homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe');
    const venvOk = fs.existsSync(venvPy);
    let venvPkgs = false;
    if (venvOk) { const r = await run(venvPy, ['-c', 'import faster_whisper, soundcard, fitz; print("ok")'], 20000); venvPkgs = /ok/.test(r.out); }
    const desktop8 = /Microsoft\.WindowsDesktop\.App (8|9|10)\./.test(dotnetR.out);
    const sttExe = path.join(ctx.resourcesDir(), 'kitsu-stt', 'kitsu-stt.exe');

    const C = [];
    C.push({ id: 'ollama', group: 'IA local', name: 'Ollama', required: true, ok: !!ollamaExe, running: ollamaUp,
      detail: ollamaExe ? (ollamaUp ? 'Instalado y funcionando' + (ver ? ' · v' + ver : '') : 'Instalado, pero no responde') : 'No está instalado: sin él Kitsu no tiene cerebro', action: ollamaExe ? (ollamaUp ? '' : 'start') : 'install', size: 1.2 * GB });
    const hasGood = inst.some((m) => m.tools);
    C.push({ id: 'model', group: 'IA local', name: 'Modelo de IA', required: true, ok: inst.length > 0, recommended: rec,
      detail: inst.length ? inst.map((m) => `${m.name} (${hw.fmt(m.size)})`).join(', ') + (hasGood ? '' : ' · ninguno usa herramientas') : 'No hay modelos descargados',
      suggestion: inst.some((m) => m.name === rec.name) ? '' : `Recomendado para tu PC: ${rec.name} (≈ ${hw.fmt(rec.size)}). ${rec.why}`, action: inst.some((m) => m.name === rec.name) ? '' : 'pull', size: rec.size });
    const needSpace = rec.size + 5 * GB;
    C.push({ id: 'models-drive', group: 'IA local', name: 'Disco de los modelos', required: false, ok: !mDriveInfo || mDriveInfo.free > needSpace,
      detail: mDriveInfo ? `${mDir} · ${hw.fmt(mDriveInfo.free)} libres en ${mDrive}` : mDir,
      suggestion: mDriveInfo && mDriveInfo.free <= needSpace && bestDrive && bestDrive.letter !== mDrive ? `Poco espacio. Te propongo guardar los modelos en ${bestDrive.letter} (${hw.fmt(bestDrive.free)} libres).` : '',
      action: mDriveInfo && mDriveInfo.free <= needSpace && bestDrive && bestDrive.letter !== mDrive ? 'move-models' : '', target: bestDrive ? bestDrive.letter + '\\OllamaModels' : '' });
    C.push({ id: 'python', group: 'Transcripción y traductor', name: 'Python 3', required: false, ok: !!realPython, detail: realPython || 'No instalado (lo necesitan la transcripción y el traductor)', action: realPython ? '' : 'install', size: 0.1 * GB });
    C.push({ id: 'whisper', group: 'Transcripción y traductor', name: 'Motor de transcripción y traductor', required: false, ok: venvOk && venvPkgs, detail: venvOk ? (venvPkgs ? 'Listo (faster-whisper, captura de audio, PDF)' : 'Entorno creado pero le faltan paquetes') : 'No instalado', action: venvOk && venvPkgs ? '' : 'whisper', needs: 'python', size: 3 * GB });
    C.push({ id: 'dotnet', group: 'Voz', name: '.NET 8 Desktop Runtime', required: false, ok: desktop8 || !fs.existsSync(sttExe), detail: desktop8 ? 'Instalado' : 'Falta: la voz por micrófono no funcionará', action: desktop8 ? '' : 'install', size: 0.06 * GB });
    C.push({ id: 'git', group: 'Modo Proyecto', name: 'Git', required: false, ok: !!git, detail: git || 'No instalado (ramas, commits, diff)', action: git ? '' : 'install', size: 0.35 * GB });
    C.push({ id: 'gh', group: 'Modo Proyecto', name: 'GitHub CLI', required: false, ok: !!gh, detail: gh || 'No instalado (issues, PR, push)', action: gh ? '' : 'install', size: 0.05 * GB });
    C.push({ id: 'node', group: 'Modo Proyecto', name: 'Node.js LTS', required: false, ok: !!node, detail: node || 'No instalado (proyectos JavaScript; Kitsu usa su propio motor si falta)', action: node ? '' : 'install', size: 0.1 * GB });
    try {
      const eng = await require('./project/engines').detect();
      C.push({ id: 'opencode', group: 'Agentes de programación', name: 'OpenCode', required: false, optional: true, ok: eng.opencode.installed, detail: eng.opencode.installed ? 'Instalado · usa tus modelos de Ollama' : (node ? 'Agente de terminal gratuito, parecido a Claude Code' : 'Necesita Node.js'), action: eng.opencode.installed || !node ? '' : 'install', needs: 'node', size: 0.15 * GB });
      C.push({ id: 'aider', group: 'Agentes de programación', name: 'Aider', required: false, optional: true, ok: eng.aider.installed, detail: eng.aider.installed ? 'Instalado · usa tus modelos de Ollama' : (realPython ? 'Programación en pareja por terminal, muy madura con Git' : 'Necesita Python'), action: eng.aider.installed || !realPython ? '' : 'install', needs: 'python', size: 0.4 * GB });
      C.push({ id: 'cline', group: 'Agentes de programación', name: 'Cline para VS Code', required: false, optional: true, ok: eng.cline.installed, detail: eng.cline.installed ? 'Instalado en VS Code' : eng.cline.vscode ? 'Falta la extensión en VS Code' : 'Instala VS Code + la extensión Cline', action: eng.cline.installed ? '' : 'install', size: (eng.cline.vscode ? 0.05 : 0.45) * GB });
    } catch (e) {}
    C.push({ id: 'claude', group: 'Modo Proyecto', name: 'Claude Code (opcional)', required: false, optional: true, ok: !!claude, detail: claude ? 'Instalado' : 'Opcional: Kitsu funciona sin él', action: claude || !node ? '' : 'install', size: 0.1 * GB });

    // --- Requisitos ---
    const instDriveInfo = dk.drives.find((d) => d.letter.toUpperCase() === installDrive);
    const reqs = [
      { name: 'Windows 10/11 de 64 bits', ok: !isWin || (os.arch() === 'x64' && +os.release().split('.')[0] >= 10), detail: dk.os || os.release() },
      { name: 'Memoria RAM (8 GB o más recomendado)', ok: h.ram.total >= 7.5 * GB, warn: h.ram.total < 15 * GB, detail: hw.fmt(h.ram.total) + ' · ' + hw.fmt(h.ram.free) + ' libres' },
      { name: 'GPU para acelerar la IA', ok: true, warn: !h.vram, detail: h.gpuName ? `${h.gpuName} · ${hw.fmt(h.vram)} dedicados` : 'Sin GPU dedicada: la IA irá por CPU (más lenta)' },
      { name: 'Espacio en el disco de Kitsu', ok: !instDriveInfo || instDriveInfo.free > 1 * GB, detail: instDriveInfo ? `${installDrive} · ${hw.fmt(instDriveInfo.free)} libres` : exeDir }
    ];
    const missingRequired = C.filter((c) => c.required && !c.ok).length;
    const res = { kitsu, hw: h, disks: dk, components: C, requirements: reqs, recommended: rec, ready: missingRequired === 0, when: new Date().toISOString() };
    if (!quick) emit({ type: 'result', data: res });
    return res;
  }

  // ---- Instalar / arreglar ----
  const WINGET = { ollama: 'Ollama.Ollama', python: 'Python.Python.3.11', dotnet: 'Microsoft.DotNet.DesktopRuntime.8', git: 'Git.Git', gh: 'GitHub.cli', node: 'OpenJS.NodeJS.LTS' };
  function terminal(title, cmd, cwd) {
    return new Promise((resolve) => {
      // Ventana visible para que veas el progreso; el asistente espera a que termine.
      // Los comandos van en un .cmd temporal (así las comillas y los "&" no se rompen).
      const f = path.join(os.tmpdir(), 'kitsu-setup-' + Date.now() + '.cmd');
      fs.writeFileSync(f, `@echo off\r\nchcp 65001 >nul\r\ntitle ${title}\r\necho.\r\necho   ${title}\r\necho.\r\n${cmd}\r\nset "KRC=%errorlevel%"\r\necho.\r\necho   Listo. Esta ventana se cierra sola.\r\ntimeout /t 5 >nul\r\nexit /b %KRC%\r\n`);
      const p = spawn('cmd.exe', ['/c', 'start', '""', '/wait', 'cmd.exe', '/c', `"${f}"`], { cwd: cwd || os.homedir(), windowsHide: false, windowsVerbatimArguments: true, stdio: 'ignore' });
      p.on('close', () => { try { fs.unlinkSync(f); } catch (e) {} });
      p.on('close', (code) => resolve(code === 0));
      p.on('error', () => resolve(false));
    });
  }
  async function install(id, opts = {}) {
    emit({ type: 'install', id, state: 'running' });
    let ok = false;
    try {
      if (WINGET[id]) {
        if (!(await where('winget'))) throw new Error('No encontré winget (Instalador de aplicaciones de Microsoft). Actualízalo desde Microsoft Store.');
        ok = await terminal('Kitsu · instalando ' + id, `winget install --id ${WINGET[id]} -e --accept-package-agreements --accept-source-agreements`);
        if (id === 'ollama') { await new Promise((r) => setTimeout(r, 3000)); await ctx.ensureOllama(); }
      } else if (id === 'start') { ok = await ctx.ensureOllama(); }
      else if (id === 'model') {
        const name = opts.name;
        if (!(await models.up())) await ctx.ensureOllama();
        await models.pull(name, (p) => emit({ type: 'pull', id, name, ...p }));
        ok = true;
      } else if (id === 'whisper') {
        let bat = path.join(ctx.resourcesDir(), 'setup', 'INSTALAR-TRANSCRIPCION.bat');
        if (!fs.existsSync(bat)) bat = path.join(ctx.resourcesDir(), 'INSTALAR-TRANSCRIPCION.bat');
        if (!fs.existsSync(bat)) throw new Error('No encuentro el instalador del motor de transcripción.');
        ok = await terminal('Kitsu · motor de transcripción', `"${bat}" < nul`);
      } else if (id === 'opencode' || id === 'aider' || id === 'cline') {
        const E = require('./project/engines');
        ok = await terminal('Kitsu · instalando ' + E.ENGINES[id].name, E.installCommand(id));
        refreshPath();
        if (id === 'opencode') { try { const inst = await models.installed(); E.configureOpencode(inst.map((m) => m.name)); } catch (e) {} }
      } else if (id === 'claude') {
        ok = await terminal('Kitsu · Claude Code', 'npm install -g @anthropic-ai/claude-code');
      } else if (id === 'move-models') {
        const target = opts.target;
        if (!/^[A-Za-z]:\\/.test(target || '')) throw new Error('Destino no válido');
        const src = hw.modelsDir();
        // Copia los modelos que ya tienes, fija OLLAMA_MODELS para tu usuario y reinicia Ollama.
        const cmd = `(if exist "${src}" robocopy "${src}" "${target}" /E /NFL /NDL /NP) & setx OLLAMA_MODELS "${target}" & taskkill /IM "ollama app.exe" /F >nul 2>nul & taskkill /IM ollama.exe /F >nul 2>nul`;
        ok = await terminal('Kitsu · mover modelos a ' + target, cmd);
        process.env.OLLAMA_MODELS = target;
        await new Promise((r) => setTimeout(r, 1500));
        const app = ctx.ollamaExe && ctx.ollamaExe() ? path.join(path.dirname(ctx.ollamaExe()), 'ollama app.exe') : '';
        if (app && fs.existsSync(app)) spawn(app, [], { detached: true, stdio: 'ignore', env: { ...process.env, OLLAMA_MODELS: target } }).unref();
        else await ctx.ensureOllama();
        ok = true;
      } else throw new Error('Componente desconocido: ' + id);
    } catch (e) { emit({ type: 'install', id, state: 'error', text: e.message }); return false; }
    emit({ type: 'install', id, state: ok ? 'done' : 'error', text: ok ? '' : 'La instalación no terminó bien (revisa la ventana).' });
    return ok;
  }

  function markSeen() { ctx.setConfig({ setupSeenVersion: ctx.version() }); return true; }
  function shouldOpen() { const c = ctx.getConfig(); return ctx.isPackaged() && c.setupSeenVersion !== ctx.version(); }
  return { check, install, disks, markSeen, shouldOpen, recommendModel };
};
