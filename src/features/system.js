// Control del sistema (solo Windows): teclas multimedia, captura, grabación y cerrar apps.
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const KEYBD = 'Add-Type \'using System;using System.Runtime.InteropServices;public class KB{[DllImport("user32.dll")]public static extern void keybd_event(byte b,byte s,uint f,IntPtr e);}\';';
const VK = { playpause: 0xB3, next: 0xB0, prev: 0xB1, stop: 0xB2, volup: 0xAF, voldown: 0xAE, mute: 0xAD };

module.exports = function createSystem(ctx) {
  const win = () => process.platform === 'win32';
  function ps(script, cb) {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true, timeout: 20000 }, cb || (() => {}));
  }
  const tap = (vk) => `[KB]::keybd_event(${vk},0,0,[IntPtr]::Zero);[KB]::keybd_event(${vk},0,2,[IntPtr]::Zero);`;

  function media(key, times = 1) {
    if (!win()) return false;
    const vk = VK[key]; if (!vk) return false;
    let s = KEYBD; for (let i = 0; i < times; i++) s += tap(vk);
    ps(s); return true;
  }

  // Captura de pantalla a PNG en Imágenes/Kitsu
  function screenshot(cb) {
    if (!win()) { cb && cb(null); return; }
    const dir = path.join(ctx.picturesDir(), 'Kitsu');
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}
    const file = path.join(dir, 'captura_' + new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19) + '.png');
    const q = file.replace(/'/g, "''");
    const script =
      "Add-Type -AssemblyName System.Windows.Forms,System.Drawing;" +
      "$b=[System.Windows.Forms.SystemInformation]::VirtualScreen;" +
      "$bmp=New-Object System.Drawing.Bitmap $b.Width,$b.Height;" +
      "$g=[System.Drawing.Graphics]::FromImage($bmp);" +
      "$g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size);" +
      "$bmp.Save('" + q + "',[System.Drawing.Imaging.ImageFormat]::Png);$g.Dispose();$bmp.Dispose();";
    ps(script, (err) => { cb && cb(err ? null : file); });
    return file;
  }

  // Alterna la grabación de la Barra de juegos de Windows (Win+Alt+R)
  function recordToggle() {
    if (!win()) return false;
    const s = KEYBD +
      '[KB]::keybd_event(0x5B,0,0,[IntPtr]::Zero);[KB]::keybd_event(0x12,0,0,[IntPtr]::Zero);[KB]::keybd_event(0x52,0,0,[IntPtr]::Zero);' +
      '[KB]::keybd_event(0x52,0,2,[IntPtr]::Zero);[KB]::keybd_event(0x12,0,2,[IntPtr]::Zero);[KB]::keybd_event(0x5B,0,2,[IntPtr]::Zero);';
    ps(s); return true;
  }

  // Cerrar una app por su ejecutable
  const IMAGE = {
    chrome: 'chrome.exe', edge: 'msedge.exe', firefox: 'firefox.exe', brave: 'brave.exe',
    word: 'winword.exe', excel: 'excel.exe', powerpoint: 'powerpnt.exe', outlook: 'outlook.exe',
    spotify: 'Spotify.exe', discord: 'Discord.exe', steam: 'steam.exe', whatsapp: 'WhatsApp.exe',
    notepad: 'notepad.exe', bloc: 'notepad.exe', 'bloc de notas': 'notepad.exe', notas: 'notepad.exe',
    paint: 'mspaint.exe', calculadora: 'CalculatorApp.exe', vscode: 'Code.exe', 'vs code': 'Code.exe',
    code: 'Code.exe', terminal: 'WindowsTerminal.exe', cmd: 'cmd.exe', explorador: 'explorer.exe'
  };
  function imageFor(name) {
    const n = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
      .replace(/^(el|la|los|las|mi|app|programa|aplicacion)\s+/,'');
    if (IMAGE[n]) return IMAGE[n];
    if (/\.exe$/i.test(n)) return n;
    return n.replace(/\s+/g, '') + '.exe';
  }
  function closeApp(name, cb) {
    if (!win()) { cb && cb(new Error('solo Windows')); return; }
    const img = imageFor(name);
    if (!/^[\w.-]{1,40}\.exe$/i.test(img)) { cb && cb(new Error('nombre no válido')); return; }
    execFile('taskkill', ['/IM', img, '/F'], { windowsHide: true }, (err, _o, se) => {
      cb && cb((err && /no se encontr|not found/i.test(String(se)) ? new Error('no estaba abierta') : err), img);
    });
  }

  // ---- Energía: bloquear, suspender, apagar, reiniciar ----
  function lock() { if (!win()) return false; execFile('rundll32.exe', ['user32.dll,LockWorkStation'], { windowsHide: true }); return true; }
  function sleep() { if (!win()) return false; ps('Add-Type -AssemblyName System.Windows.Forms;[System.Windows.Forms.Application]::SetSuspendState("Suspend",$false,$false)'); return true; }
  function shutdown() { if (!win()) return false; execFile('shutdown', ['/s', '/t', '20', '/c', 'Kitsu apagará el equipo en 20 s. Escribe "cancela el apagado" para detenerlo.'], { windowsHide: true }); return true; }
  function restart() { if (!win()) return false; execFile('shutdown', ['/r', '/t', '20', '/c', 'Kitsu reiniciará el equipo en 20 s. Escribe "cancela el apagado" para detenerlo.'], { windowsHide: true }); return true; }
  function cancelPower() { if (!win()) return false; execFile('shutdown', ['/a'], { windowsHide: true }, () => {}); return true; }

  // ---- Papelera de reciclaje ----
  function emptyRecycleBin(cb) {
    if (!win()) { cb && cb(new Error('solo Windows')); return; }
    ps('Clear-RecycleBin -Force -ErrorAction SilentlyContinue', (err) => cb && cb(err));
  }

  // ---- Batería: %, cargando y minutos restantes ----
  function battery(cb) {
    if (!win()) { cb && cb(null); return; }
    ps("$b=Get-CimInstance Win32_Battery; if($b){ '{0}|{1}|{2}' -f $b.EstimatedChargeRemaining,$b.BatteryStatus,$b.EstimatedRunTime } else { 'none' }", (err, out) => {
      if (err || !out || /none/.test(out)) return cb && cb(null);
      const [pct, status, mins] = String(out).trim().split('|');
      cb && cb({ percent: parseInt(pct, 10), charging: status === '2', minutes: parseInt(mins, 10) || 0 });
    });
  }

  // ---- Estado del PC: CPU, RAM y disco ----
  function status(cb) {
    if (!win()) { cb && cb(null); return; }
    const s = "$os=Get-CimInstance Win32_OperatingSystem;"
      + "$free=[math]::Round($os.FreePhysicalMemory/1MB,1);$tot=[math]::Round($os.TotalVisibleMemorySize/1MB,1);"
      + "$cpu=(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average;"
      + "$d=Get-PSDrive C;$df=[math]::Round($d.Free/1GB,0);$dt=[math]::Round(($d.Used+$d.Free)/1GB,0);"
      + "'{0}|{1}|{2}|{3}|{4}' -f $free,$tot,$df,$dt,$cpu";
    ps(s, (err, out) => {
      if (err || !out) return cb && cb(null);
      const [ramFree, ramTot, diskFree, diskTot, cpu] = String(out).trim().split('|').map(Number);
      cb && cb({ ramFree, ramTot, ramUsed: +(ramTot - ramFree).toFixed(1), diskFree, diskTot, cpu: cpu || 0 });
    });
  }

  // ---- Brillo de la pantalla (portátiles) ----
  function brightness(action, value, cb) {
    if (!win()) { cb && cb(new Error('solo Windows')); return; }
    const setTo = (pct) => {
      pct = Math.max(0, Math.min(100, Math.round(pct)));
      ps(`(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods).WmiSetBrightness(1,${pct})`, (e) => cb && cb(e, pct));
    };
    if (action === 'set') return setTo(value);
    ps('(Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightness -ErrorAction SilentlyContinue).CurrentBrightness', (e, out) => {
      const cur = parseInt(String(out || '').trim().split(/\s+/)[0], 10);
      const base = isNaN(cur) ? 50 : cur;
      setTo(base + (action === 'down' ? -(value || 15) : (value || 15)));
    });
  }

  // ---- Modo oscuro / claro de Windows ----
  function darkMode(on, cb) {
    if (!win()) { cb && cb(new Error('solo Windows')); return; }
    const v = on ? 0 : 1;   // 0 = oscuro, 1 = claro
    const p = 'HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
    ps(`Set-ItemProperty -Path '${p}' -Name AppsUseLightTheme -Value ${v}; Set-ItemProperty -Path '${p}' -Name SystemUsesLightTheme -Value ${v}`, (e) => cb && cb(e));
  }

  // ---- Wi-Fi: conectar / desconectar (desconectar no requiere admin) ----
  function wifi(on, cb) {
    if (!win()) { cb && cb(new Error('solo Windows')); return; }
    if (!on) { execFile('netsh', ['wlan', 'disconnect'], { windowsHide: true }, (e) => cb && cb(e)); return; }
    // reconecta al último perfil guardado
    ps("$p=(netsh wlan show profiles) | Select-String ':\\s*(.+)$' | ForEach-Object { $_.Matches.Groups[1].Value.Trim() } | Select-Object -First 1; if($p){ netsh wlan connect name=\"$p\" }", (e) => cb && cb(e));
  }

  return { media, screenshot, recordToggle, closeApp, imageFor, lock, sleep, shutdown, restart, cancelPower, emptyRecycleBin, battery, status, brightness, darkMode, wifi };
};
