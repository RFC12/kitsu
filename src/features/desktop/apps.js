// ApplicationDiscoveryService — detecta aplicaciones INSTALADAS (no solo accesos del Escritorio).
// Fuentes: Menú Inicio (usuario + global), apps de la Tienda (AppX) y, de forma complementaria,
// el registro de desinstalación. Resuelve una identidad estable y deduplica entre fuentes.
const { execFile } = require('child_process');
const path = require('path');

// PowerShell que recoge las apps instaladas como JSON. Nunca lanza; si falla, devolvemos [].
const PS = `
$ErrorActionPreference='SilentlyContinue';
$out=New-Object System.Collections.ArrayList;
$ws=New-Object -ComObject WScript.Shell;
# --- Menú Inicio (usuario + global): la mayoría de apps crean aquí su acceso ---
$dirs=@("$env:APPDATA\\Microsoft\\Windows\\Start Menu\\Programs","$env:ProgramData\\Microsoft\\Windows\\Start Menu\\Programs");
foreach($d in $dirs){ if(Test-Path $d){ Get-ChildItem -Path $d -Filter *.lnk -Recurse -ErrorAction SilentlyContinue | %{
  try{ $s=$ws.CreateShortcut($_.FullName);
    $t=$s.TargetPath;
    if($t -and ($t -match '\\\\(unins|setup|update|crash|report|repair|readme|license|help|website|web|url)' )){ return }
    [void]$out.Add([pscustomobject]@{ src='startmenu'; name=$_.BaseName; path=$_.FullName; target=$t; icon=$s.IconLocation; install=$s.WorkingDirectory; publisher='' })
  }catch{} } } }
# --- Registro de desinstalación (complemento: apps con InstallLocation real) ---
$uk=@('HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*','HKCU:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\*');
foreach($k in $uk){ Get-ItemProperty $k -ErrorAction SilentlyContinue | ?{ $_.DisplayName -and -not $_.SystemComponent -and ($_.InstallLocation -or ($_.DisplayIcon -match '\\.exe')) -and ($_.DisplayName -notmatch '(update|hotfix|redistributable|runtime|driver|KB\\d|Microsoft Visual C\\+\\+|\\.NET)') } | %{
  $ic=$_.DisplayIcon; if($ic){ $ic=$ic.Split(',')[0] }
  [void]$out.Add([pscustomobject]@{ src='registry'; name=$_.DisplayName; path=''; target=$ic; icon=$ic; install=$_.InstallLocation; publisher=$_.Publisher }) } }
$out | ConvertTo-Json -Compress -Depth 3
`;

// Identidad estable: AppX(pfn) → exe de destino → install+nombre → nombre.
function identityOf(a) {
  if (a.pfn) return 'pfn:' + String(a.pfn).toLowerCase();
  let exe = (a.target && /\.exe$/i.test(a.target)) ? a.target : (a.icon && /\.exe$/i.test(a.icon.split(',')[0]) ? a.icon.split(',')[0] : '');
  if (exe) return 'exe:' + exe.toLowerCase();
  if (a.install) return 'loc:' + (String(a.install).toLowerCase() + '|' + String(a.name || '').toLowerCase());
  return 'name:' + String(a.name || '').toLowerCase();
}

// Deduplica: misma identidad = una sola app, fusionando metadatos (preferimos los del Menú Inicio).
function dedup(list) {
  const byId = new Map();
  const rank = { startmenu: 3, appx: 2, registry: 1 };
  for (const a of list) {
    if (!a || !a.name) continue;
    const id = identityOf(a);
    const prev = byId.get(id);
    if (!prev) { byId.set(id, { ...a, id, launch: launchFor(a) }); continue; }
    // fusionar: rellenar huecos y quedarnos con la fuente de mayor rango para path/target/icon
    const merged = { ...prev };
    if ((rank[a.src] || 0) > (rank[prev.src] || 0)) { merged.src = a.src; merged.path = a.path || prev.path; merged.target = a.target || prev.target; merged.icon = a.icon || prev.icon; }
    merged.target = merged.target || a.target; merged.icon = merged.icon || a.icon;
    merged.install = merged.install || a.install; merged.publisher = merged.publisher || a.publisher; merged.pfn = merged.pfn || a.pfn;
    merged.launch = launchFor(merged);
    byId.set(id, merged);
  }
  return [...byId.values()];
}

// Cómo se abre: AppX por AUMID (shell:AppsFolder) · Menú Inicio por su .lnk · si no, el exe.
function launchFor(a) {
  if (a.pfn) return { kind: 'appx', pfn: a.pfn };
  if (a.src === 'startmenu' && a.path) return { kind: 'path', path: a.path };
  if (a.target && /\.exe$/i.test(a.target)) return { kind: 'path', path: a.target };
  return a.path ? { kind: 'path', path: a.path } : null;
}

// Convierte una app descubierta en un "item" que entiende el clasificador y el grupo.
function toItem(a) {
  return {
    id: a.id,
    displayName: a.name,
    fileName: a.name,
    path: a.path || a.target || '',
    target: a.target || a.install || '',
    iconLocation: a.icon || '',
    publisher: a.publisher || '',
    install: a.install || '',
    itemType: 'app',
    extension: a.src === 'appx' ? '.appx' : (a.path ? path.extname(a.path).toLowerCase() : '.exe'),
    source: 'installed',
    launch: a.launch || null
  };
}

function scanInstalled(cb) {
  cb = cb || (() => {});
  if (process.platform !== 'win32') return cb([]);
  try {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS],
      { windowsHide: true, timeout: 25000, maxBuffer: 1024 * 1024 * 16 }, (err, out) => {
        if (err || !out) return cb([]);
        let arr = [];
        try { const j = JSON.parse(String(out)); arr = Array.isArray(j) ? j : [j]; } catch { return cb([]); }
        cb(dedup(arr).map(toItem));
      });
  } catch { cb([]); }
}

module.exports = { scanInstalled, identityOf, dedup, toItem, launchFor };
