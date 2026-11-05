// Cierra VENTANAS de navegador REPETIDAS (mismo navegador + mismo título) de forma segura:
//  - cierra con WM_CLOSE (como pulsar la X: el navegador puede preguntar si hay algo sin guardar),
//  - conserva SIEMPRE una de cada grupo de duplicados,
//  - NUNCA cierra si hay AUDIO sonando (para no cortar un vídeo/música),
//  - no toca ventanas que no sean de navegador.
// No usa inyección ni nada invasivo; solo enumera ventanas y envía WM_CLOSE.
const { execFile } = require('child_process');

const BROWSERS = new Set(['brave', 'chrome', 'msedge', 'firefox', 'opera', 'opera_gx', 'vivaldi', 'browser', 'iexplore']);

const PS_LIST = `
$ErrorActionPreference='SilentlyContinue';
$code=@"
using System;using System.Text;using System.Collections.Generic;using System.Runtime.InteropServices;
public class WL{
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb,IntPtr l);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr h);
 [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h,StringBuilder s,int n);
 [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 public delegate bool EnumProc(IntPtr h,IntPtr l);
 public static List<string> R=new List<string>();
 public static bool Cb(IntPtr h,IntPtr l){ if(!IsWindowVisible(h))return true; int n=GetWindowTextLength(h); if(n==0)return true; var sb=new StringBuilder(n+1); GetWindowText(h,sb,sb.Capacity); uint pid; GetWindowThreadProcessId(h,out pid); R.Add(((long)h)+"|"+pid+"|"+sb.ToString()); return true; }
 public static string Run(){ R.Clear(); EnumWindows(Cb,IntPtr.Zero); return string.Join("\\n",R); }
}
"@;
Add-Type -TypeDefinition $code;
$rows=[WL]::Run();
$procs=@{}; Get-Process | %{ $procs[[string]$_.Id]=$_.ProcessName };
($rows -split "\`n") | %{ $p=$_.Split('|'); if($p.Count -ge 3){ $pn=$procs[$p[1]]; if($pn){ "$($p[0])|$pn|$(($p[2..($p.Count-1)]) -join '|')" } } }
`;

function psClose(handles) {
  const list = handles.map((h) => '[IntPtr]' + h).join(',');
  return `$ErrorActionPreference='SilentlyContinue';
$sig='using System;using System.Runtime.InteropServices;public class WC{[DllImport("user32.dll")]public static extern IntPtr PostMessage(IntPtr h,uint m,IntPtr w,IntPtr l);}';
Add-Type -TypeDefinition $sig;
@(${list}) | %{ [void][WC]::PostMessage($_,0x0010,[IntPtr]::Zero,[IntPtr]::Zero) };
Write-Output 'done'`;
}

function run(cmd, cb) {
  if (process.platform !== 'win32') return cb(null, '');
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd],
    { windowsHide: true, timeout: 9000 }, (err, out) => cb(err, String(out || '')));
}

// Devuelve los grupos de duplicados: [{ key, keep, close:[hwnd...] , title, proc }]
function findDuplicates(rows) {
  const wins = [];
  for (const line of rows.split(/\r?\n/)) {
    const i1 = line.indexOf('|'); if (i1 < 0) continue;
    const i2 = line.indexOf('|', i1 + 1); if (i2 < 0) continue;
    const hwnd = line.slice(0, i1).trim();
    const proc = line.slice(i1 + 1, i2).trim().toLowerCase();
    const title = line.slice(i2 + 1).trim();
    if (!BROWSERS.has(proc)) continue;
    // ignorar títulos vacíos o genéricos
    if (!title || title.length < 2) continue;
    wins.push({ hwnd, proc, title });
  }
  const groups = new Map();
  for (const w of wins) {
    const key = w.proc + '|' + w.title.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(w);
  }
  const dups = [];
  for (const [key, arr] of groups) {
    if (arr.length > 1) dups.push({ key, title: arr[0].title, proc: arr[0].proc, keep: arr[0].hwnd, close: arr.slice(1).map((w) => w.hwnd) });
  }
  return dups;
}

module.exports = function createDupWin(log) {
  log = log || (() => {});
  // Analiza y devuelve los duplicados encontrados (sin cerrar nada).
  function scan(cb) {
    run(PS_LIST, (err, out) => {
      if (err) { log('DupWinScanFailed', (err.message || '').slice(0, 60)); return cb([]); }
      cb(findDuplicates(out));
    });
  }
  // Cierra los duplicados. audioPlaying=true → NO cierra nada (puede haber un vídeo).
  function clean(audioPlaying, cb) {
    cb = cb || (() => {});
    if (audioPlaying) { log('DupWinSkippedAudio'); return cb({ closed: 0, skippedAudio: true }); }
    scan((dups) => {
      const handles = [];
      for (const d of dups) for (const h of d.close) handles.push(h);
      if (!handles.length) return cb({ closed: 0 });
      run(psClose(handles), () => { log('DupWinClosed', handles.length); cb({ closed: handles.length, groups: dups.length }); });
    });
  }
  return { scan, clean };
};
