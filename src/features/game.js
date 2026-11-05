// Detecta si hay una app en PANTALLA COMPLETA (normalmente un juego) para activar el modo gaming.
const { execFile } = require('child_process');

const PS = `
$ErrorActionPreference='SilentlyContinue';
Add-Type -AssemblyName System.Windows.Forms;
$code=@"
using System;using System.Runtime.InteropServices;
public class FG {
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L,T,R,B; }
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
}
"@;
Add-Type -TypeDefinition $code;
while($true){
 $h=[FG]::GetForegroundWindow();
 $r=New-Object FG+RECT;
 [void][FG]::GetWindowRect($h,[ref]$r);
 $w=$r.R-$r.L; $hh=$r.B-$r.T;
 $scr=[System.Windows.Forms.Screen]::FromHandle($h).Bounds;
 $full=0; if($w -ge $scr.Width -and $hh -ge $scr.Height){ $full=1 }
 Write-Output ("G|"+$full);
 Start-Sleep -Seconds 5;
}
`;

module.exports = function createGame(ctx) {
  let proc = null, buf = '';
  function start() {
    if (proc || process.platform !== 'win32') return;
    try {
      proc = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS], { windowsHide: true });
      proc.stdout.on('data', (d) => {
        buf += d; let i;
        while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (l.startsWith('G|')) ctx.onFull(l.slice(2) === '1'); }
      });
      proc.on('error', () => { proc = null; });
      proc.on('close', () => { proc = null; });
    } catch { proc = null; }
  }
  function stop() { if (proc) { try { proc.kill(); } catch {} proc = null; } }
  return { start, stop, active: () => !!proc };
};
