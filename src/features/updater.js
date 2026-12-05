// Auto-actualización de Kitsu desde GitHub Releases — con ventana propia (porcentaje, velocidad,
// tiempo restante, novedades), instalación silenciosa y reinicio automático.
// Solo funciona en la versión INSTALADA (el instalador NSIS); la portable no se auto-actualiza.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (e) { autoUpdater = null; }

function stripHtml(h) {
  return String(h || '').replace(/<\/(p|li|h\d|div)>/gi, '\n').replace(/<br\s*\/?>/gi, '\n').replace(/<li>/gi, '• ')
    .replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n').trim();
}
function notesOf(info) {
  const rn = info && info.releaseNotes;
  if (!rn) return '';
  if (Array.isArray(rn)) return rn.map((n) => stripHtml(n.note || '')).join('\n\n').slice(0, 4000);
  return stripHtml(rn).slice(0, 4000);
}

// Barra de instalación que sigue visible mientras Kitsu está cerrado (PowerShell + WinForms, sin consola).
// Estima el progreso con la duración real de la última instalación y se cierra sola cuando el nuevo Kitsu arranca.
function installSplashScript({ version, estMs, accent, exe }) {
  const esc = (s) => String(s).replace(/'/g, "''");
  return `
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$acc = [System.Drawing.ColorTranslator]::FromHtml('${esc(accent)}')
$f = New-Object Windows.Forms.Form
$f.FormBorderStyle = 'None'; $f.StartPosition = 'CenterScreen'; $f.Size = New-Object Drawing.Size(440,150)
$f.BackColor = [Drawing.Color]::FromArgb(22,22,28); $f.TopMost = $true; $f.ShowInTaskbar = $true; $f.Text = 'Kitsu — instalando'
$t = New-Object Windows.Forms.Label; $t.Text = 'Instalando Kitsu ${esc(version)}'; $t.ForeColor = [Drawing.Color]::White
$t.Font = New-Object Drawing.Font('Segoe UI Semibold', 13); $t.AutoSize = $true; $t.Location = New-Object Drawing.Point(24,20); $f.Controls.Add($t)
$s = New-Object Windows.Forms.Label; $s.Text = 'Preparando archivos…'; $s.ForeColor = [Drawing.Color]::FromArgb(170,170,185)
$s.Font = New-Object Drawing.Font('Segoe UI', 9.5); $s.AutoSize = $true; $s.Location = New-Object Drawing.Point(25,52); $f.Controls.Add($s)
$p = New-Object Windows.Forms.Label; $p.Text = '0 %'; $p.ForeColor = $acc; $p.Font = New-Object Drawing.Font('Segoe UI Semibold', 10)
$p.AutoSize = $true; $p.Location = New-Object Drawing.Point(375,52); $f.Controls.Add($p)
$bar = New-Object Windows.Forms.Panel; $bar.Location = New-Object Drawing.Point(25,86); $bar.Size = New-Object Drawing.Size(390,8)
$bar.BackColor = [Drawing.Color]::FromArgb(48,48,58); $f.Controls.Add($bar)
$fill = New-Object Windows.Forms.Panel; $fill.Location = New-Object Drawing.Point(0,0); $fill.Size = New-Object Drawing.Size(0,8); $fill.BackColor = $acc; $bar.Controls.Add($fill)
$n = New-Object Windows.Forms.Label; $n.Text = 'Kitsu se abrirá solo al terminar.'; $n.ForeColor = [Drawing.Color]::FromArgb(120,120,135)
$n.Font = New-Object Drawing.Font('Segoe UI', 8.5); $n.AutoSize = $true; $n.Location = New-Object Drawing.Point(25,108); $f.Controls.Add($n)
$f.Add_Paint({ param($o,$e) $pen = New-Object Drawing.Pen($acc,1); $e.Graphics.DrawRectangle($pen,0,0,$f.Width-1,$f.Height-1) })
$sw = [Diagnostics.Stopwatch]::StartNew(); $est = ${Math.max(8000, Math.min(180000, estMs | 0))}; $done = $false; $shown = 0.0
$steps = @('Preparando archivos…','Cerrando procesos de Kitsu…','Copiando la nueva versión…','Actualizando componentes…','Registrando accesos directos…','Abriendo Kitsu…')
$tm = New-Object Windows.Forms.Timer; $tm.Interval = 60
$tm.Add_Tick({
  $el = $sw.ElapsedMilliseconds
  # curva "inteligente": avanza rápido al principio, se frena al acercarse al final estimado y nunca pasa del 96 % hasta que el nuevo Kitsu arranca
  $target = 96 * (1 - [Math]::Exp(-2.2 * $el / $est))
  if ($script:done) { $target = 100 }
  $script:shown = $script:shown + ($target - $script:shown) * 0.18
  $pc = [Math]::Min(100, [Math]::Round($script:shown))
  $fill.Width = [int](390 * $script:shown / 100); $p.Text = "$pc %"
  $i = [Math]::Min($steps.Count - 2, [int]($script:shown / 19)); if ($script:done) { $i = $steps.Count - 1 }
  $s.Text = $steps[$i]
  if (-not $script:done -and ($el % 600) -lt 70 -and $el -gt 4000) {
    $k = Get-Process -Name 'Kitsu' -ErrorAction SilentlyContinue | Where-Object { $_.StartTime -gt (Get-Date).AddMilliseconds(-$el) }
    $inst = Get-Process | Where-Object { $_.Path -like '*Kitsu-Instalador*' -or $_.ProcessName -like '*Kitsu-Instalador*' -or $_.ProcessName -like 'Un_A*' }
    if ($k -and -not $inst) { $script:done = $true; $script:doneAt = $el }
  }
  if ($script:done -and $script:shown -gt 99.4) { $f.Close() }
  if ($el -gt ($est * 4 + 60000)) { $f.Close() }
})
$f.Add_Shown({ $tm.Start() })
[void]$f.ShowDialog()
`;
}

module.exports = function createUpdater(ctx) {
  // ctx: notify, say, isDev, version, beforeQuit, onState(state), canAutoRestart() -> bool,
  //      getConfig(), saveConfig(), userData(), accent()
  const say = (t) => { try { ctx.say && ctx.say(t); } catch {} };
  const note = (t, b, cb) => { try { ctx.notify && ctx.notify(t, b, cb); } catch {} };
  let state = { phase: 'idle', version: null, current: ctx.version ? ctx.version() : '', percent: 0 };
  const emit = (patch) => { state = { ...state, ...patch, at: Date.now() }; try { ctx.onState && ctx.onState(state); } catch {} };
  const markerFile = () => path.join(ctx.userData(), 'update-pending.json');

  // ¿Acabamos de actualizarnos? -> mostrar "Actualizado ✓" con las novedades
  function justUpdated() {
    try {
      const m = JSON.parse(fs.readFileSync(markerFile(), 'utf8'));
      fs.unlinkSync(markerFile());
      const cur = ctx.version();
      if (m && m.to === cur) {
        const took = Date.now() - (m.at || Date.now());
        if (took > 3000 && took < 10 * 60 * 1000) { const c = ctx.getConfig(); c.lastInstallMs = Math.round(took); ctx.saveConfig(); }
        return { from: m.from, to: cur, notes: m.notes || '', took };
      }
    } catch {}
    return null;
  }

  if (!autoUpdater) {
    return {
      check: () => say('La auto-actualización no está disponible en esta versión 🛠️'),
      checkSilent: () => {}, installNow: () => {}, postpone: () => {}, getState: () => state, justUpdated
    };
  }

  let mode = 'auto';
  let busy = false;
  let countdown = null;
  let lastProg = { t: 0, b: 0 };
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  try { autoUpdater.logger = null; } catch {}

  autoUpdater.on('checking-for-update', () => { if (mode === 'manual') emit({ phase: 'checking', percent: 0 }); });
  autoUpdater.on('update-available', (info) => {
    busy = true;
    emit({ phase: 'downloading', version: info && info.version, notes: notesOf(info), percent: 0, transferred: 0, total: 0, bps: 0, eta: null, show: true });
    say('¡Hay una versión nueva de Kitsu (' + (info && info.version) + ')! La estoy descargando 🦊⬇️');
  });
  autoUpdater.on('update-not-available', () => {
    if (mode === 'manual') { emit({ phase: 'uptodate' }); say('Ya tienes la última versión de Kitsu ✨'); }
  });
  autoUpdater.on('download-progress', (p) => {
    if (!p) return;
    const now = Date.now();
    if (now - lastProg.t < 250 && p.percent < 100) return;   // como mucho 4 actualizaciones por segundo
    lastProg = { t: now, b: p.transferred };
    const bps = p.bytesPerSecond || 0;
    const eta = bps > 0 ? Math.max(0, Math.round((p.total - p.transferred) / bps)) : null;
    emit({ phase: 'downloading', percent: Math.max(0, Math.min(100, p.percent || 0)), transferred: p.transferred, total: p.total, bps, eta });
  });
  autoUpdater.on('update-downloaded', (info) => {
    busy = false;
    const v = info && info.version;
    emit({ phase: 'ready', version: v, percent: 100, notes: notesOf(info) || state.notes });
    // instalar y reiniciar solo, salvo que estés jugando o el agente esté trabajando: entonces al cerrar Kitsu
    const can = !ctx.canAutoRestart || ctx.canAutoRestart();
    const auto = ctx.getConfig().autoRestartUpdate !== false;
    if (can && auto) startCountdown(12);
    else {
      emit({ phase: 'ready', deferred: true });
      note('Kitsu ' + v + ' listo', 'Se instalará al cerrar Kitsu. Haz clic para instalar y reiniciar ahora.', () => installNow());
    }
  });
  autoUpdater.on('error', (e) => {
    busy = false;
    const msg = String(e && e.message || e).split('\n')[0].slice(0, 160);
    if (mode === 'manual' || state.phase === 'downloading') emit({ phase: 'error', error: msg });
  });

  function startCountdown(sec) {
    clearInterval(countdown);
    let left = sec;
    emit({ phase: 'countdown', left });
    countdown = setInterval(() => {
      left -= 1;
      if (left <= 0) { clearInterval(countdown); countdown = null; installNow(); }
      else emit({ phase: 'countdown', left });
    }, 1000);
  }
  function postpone() {
    clearInterval(countdown); countdown = null;
    emit({ phase: 'ready', deferred: true });
    say('Vale, la actualización se instalará cuando cierres Kitsu 💚');
  }

  function installNow() {
    clearInterval(countdown); countdown = null;
    emit({ phase: 'installing', percent: 0 });
    const v = state.version || '';
    try { fs.writeFileSync(markerFile(), JSON.stringify({ from: ctx.version(), to: v, at: Date.now(), notes: state.notes || '' })); } catch {}
    // barra de instalación que sigue en pantalla mientras Kitsu se reemplaza
    try {
      if (process.platform === 'win32') {
        const ps1 = path.join(os.tmpdir(), 'kitsu-install-splash.ps1');
        fs.writeFileSync(ps1, '﻿' + installSplashScript({ version: v, estMs: ctx.getConfig().lastInstallMs || 25000, accent: (ctx.accent && ctx.accent()) || '#FF8A3D' }), 'utf8');
        spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-STA', '-File', ps1], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      }
    } catch {}
    setTimeout(() => {
      try { ctx.beforeQuit && ctx.beforeQuit(); } catch {}
      // isSilent=true (sin asistente), isForceRunAfter=true (vuelve a abrir Kitsu al terminar)
      try { autoUpdater.quitAndInstall(true, true); } catch { emit({ phase: 'error', error: 'No pude lanzar el instalador.' }); }
    }, 900);
  }

  function check(manual) {
    mode = manual ? 'manual' : 'auto';
    if (ctx.isDev && ctx.isDev()) { if (manual) { emit({ phase: 'error', error: 'En modo desarrollo no se buscan actualizaciones.' }); } return; }
    if (state.phase === 'ready' || state.phase === 'countdown') { if (manual) emit({ ...state, show: true }); return; }
    if (busy) { if (manual) emit({ ...state, show: true }); return; }
    try { autoUpdater.checkForUpdates().catch((e) => { if (manual) emit({ phase: 'error', error: String(e && e.message || e).slice(0, 160) }); }); } catch {}
  }

  return {
    check: () => check(true),
    checkSilent: () => check(false),
    installNow, postpone,
    getState: () => state,
    justUpdated
  };
};
