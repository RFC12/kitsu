// WindowsDesktopHost — ÚNICO lugar con acceso Win32 (vía PowerShell, sin addons nativos).
// Oculta/muestra la vista de iconos nativa del Escritorio (SysListView32) de forma REVERSIBLE:
// NO mueve archivos ni posiciones; solo oculta/muestra el ListView, así Windows conserva todo.
// Reaquiere los handles en CADA llamada (sobrevive a reinicios de Explorer). Nunca lanza: devuelve {ok:false}.
const { execFile } = require('child_process');

const PS_BASE = `
$ErrorActionPreference='SilentlyContinue';
$code=@"
using System;using System.Runtime.InteropServices;
public class KHost {
 [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c,string w);
 [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p,IntPtr c,string cl,string w);
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int n);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb,IntPtr l);
 public delegate bool EnumProc(IntPtr h,IntPtr l);
 static IntPtr _found;
 public static IntPtr FindDefView(){
   IntPtr progman=FindWindow("Progman",null);
   IntPtr dv=FindWindowEx(progman,IntPtr.Zero,"SHELLDLL_DefView",null);
   if(dv!=IntPtr.Zero) return dv;
   _found=IntPtr.Zero;
   EnumWindows(delegate(IntPtr h,IntPtr l){
     IntPtr d=FindWindowEx(h,IntPtr.Zero,"SHELLDLL_DefView",null);
     if(d!=IntPtr.Zero){_found=d;return false;} return true; },IntPtr.Zero);
   return _found;
 }
 public static IntPtr FindListView(){
   IntPtr dv=FindDefView(); if(dv==IntPtr.Zero) return IntPtr.Zero;
   return FindWindowEx(dv,IntPtr.Zero,"SysListView32",null);
 }
}
"@;
Add-Type -TypeDefinition $code;
$lv=[KHost]::FindListView();
if($lv -eq [IntPtr]::Zero){ Write-Output 'ERR|nolistview'; exit }
`;

function action(a) {
  return PS_BASE + `
if('${a}' -eq 'hide'){ [void][KHost]::ShowWindow($lv,0); Write-Output 'HIDDEN' }
elseif('${a}' -eq 'show'){ [void][KHost]::ShowWindow($lv,5); Write-Output 'VISIBLE' }
else { if([KHost]::IsWindowVisible($lv)){ Write-Output 'VISIBLE' } else { Write-Output 'HIDDEN' } }
`;
}

// Ancla una ventana (por HWND) al ESCRITORIO (WorkerW/Progman) para que viva en el nivel del
// escritorio y NUNCA tape otras apps (estilo Fences). Reversible: la ventana es de Kitsu y al
// cerrarla desaparece. No es invasivo: solo SetParent a la ventana del escritorio.
function EMBED_PS(hwnd) {
  return `$ErrorActionPreference='SilentlyContinue';
$code=@"
using System;using System.Runtime.InteropServices;
public class KEmbed {
 [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c,string w);
 [DllImport("user32.dll")] public static extern IntPtr FindWindowEx(IntPtr p,IntPtr c,string cl,string w);
 [DllImport("user32.dll")] public static extern IntPtr SetParent(IntPtr child,IntPtr parent);
 [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h,uint m,IntPtr w,IntPtr l,uint f,uint t,out IntPtr r);
 [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb,IntPtr l);
 public delegate bool EnumProc(IntPtr h,IntPtr l);
 static IntPtr _w;
 public static IntPtr Worker(){
   IntPtr pm=FindWindow("Progman",null);
   IntPtr r; SendMessageTimeout(pm,0x052C,IntPtr.Zero,IntPtr.Zero,0,1000,out r);
   _w=IntPtr.Zero;
   EnumWindows(delegate(IntPtr top,IntPtr l){
     if(FindWindowEx(top,IntPtr.Zero,"SHELLDLL_DefView",null)!=IntPtr.Zero){
       IntPtr sib=FindWindowEx(IntPtr.Zero,top,"WorkerW",null);
       if(sib!=IntPtr.Zero)_w=sib;
     }
     return true;
   },IntPtr.Zero);
   if(_w==IntPtr.Zero) _w=pm;
   return _w;
 }
}
"@;
Add-Type -TypeDefinition $code;
$w=[KEmbed]::Worker();
if($w -eq [IntPtr]::Zero){ Write-Output 'ERR|noworker'; exit }
[void][KEmbed]::SetParent([IntPtr][int64]${hwnd}, $w);
Write-Output ('OK|'+$w.ToInt64());`;
}

module.exports = function createDesktopHost(log) {
  log = log || (() => {});
  function embedInDesktop(hwnd, cb) {
    cb = cb || (() => {});
    if (process.platform !== 'win32' || !hwnd) return cb({ ok: false });
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', EMBED_PS(String(hwnd))],
        { windowsHide: true, timeout: 8000 }, (err, out) => {
          const s = String(out || '').trim();
          if (err || !s.startsWith('OK')) { log('DesktopEmbedFailed', (s || (err && err.message) || '').slice(0, 60)); return cb({ ok: false }); }
          log('DesktopWindowEmbedded'); cb({ ok: true });
        });
    } catch (e) { cb({ ok: false }); }
  }
  function run(a, cb) {
    cb = cb || (() => {});
    if (process.platform !== 'win32') return cb({ ok: false, reason: 'not-windows' });
    try {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', action(a)],
        { windowsHide: true, timeout: 8000 }, (err, out) => {
          const s = String(out || '').trim();
          if (err || s.startsWith('ERR') || (s !== 'HIDDEN' && s !== 'VISIBLE')) {
            log('DesktopHostFailed', (s || (err && err.message) || '').slice(0, 60));
            return cb({ ok: false, reason: s || (err && err.message) || 'unknown' });
          }
          cb({ ok: true, visible: s === 'VISIBLE' });
        });
    } catch (e) { cb({ ok: false, reason: String(e.message) }); }
  }
  return {
    attach: (cb) => { run('status', (r) => { if (r.ok) log('DesktopHostAttached'); cb && cb(r); }); },
    hideIcons: (cb) => run('hide', cb),
    showIcons: (cb) => run('show', cb),
    status: (cb) => run('status', cb),
    embedInDesktop
  };
};
