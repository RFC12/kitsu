// Reparar PC: catálogo de arreglos automáticos para los problemas típicos de Windows.
// Cada arreglo es un script de PowerShell corto, visible y reversible en lo posible.
// Los que tocan servicios del sistema piden permiso de administrador (UAC) una sola vez.
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const HEAD = "$ErrorActionPreference='SilentlyContinue'; $ProgressPreference='SilentlyContinue'\nfunction Ok($m){ Write-Output ('OK  ' + $m) }\nfunction Info($m){ Write-Output ('··  ' + $m) }\nfunction Warn($m){ Write-Output ('!!  ' + $m) }\n";

// Tareas programadas que lanzan un intérprete (cmd, powershell, msbuild…) sobre algo guardado en una
// carpeta donde cualquiera puede escribir. Es el patrón clásico de malware (y de las "ventanas CMD que salen solas").
const SUSPECT = `
function Get-SuspectTasks {
  $hosts = 'cmd(\\.exe)?$|powershell(\\.exe)?$|pwsh(\\.exe)?$|wscript(\\.exe)?$|cscript(\\.exe)?$|mshta(\\.exe)?$|msbuild(\\.exe)?$|rundll32(\\.exe)?$|regsvr32(\\.exe)?$|conhost(\\.exe)?$'
  $where = '\\\\AppData\\\\|\\\\Temp\\\\|\\\\ProgramData\\\\|\\\\Users\\\\Public\\\\|%appdata%|%localappdata%|%temp%|%public%'
  Get-ScheduledTask | Where-Object { $_.TaskPath -notlike '\\Microsoft\\*' -and $_.State -ne 'Disabled' } | ForEach-Object {
    $t = $_
    foreach ($a in $t.Actions) {
      $exe = ([string]$a.Execute).Trim('"'); $all = ([string]$a.Execute + ' ' + [string]$a.Arguments)
      if ((($exe -match $hosts) -and ($all -match $where)) -or (($exe -match $where) -and ($exe -match '\\.(cmd|bat|vbs|js|ps1|hta|scr)$'))) {
        [pscustomobject]@{ Name = $t.TaskName; Path = $t.TaskPath; Hidden = $t.Settings.Hidden; Action = $all }
      }
    }
  }
}
`;

const FIXES = [
  {
    id: 'captura', icon: '📸', title: 'La captura de pantalla no funciona',
    desc: 'Reinicia Recortes, reactiva Impr Pant y Win+Shift+S, repara el portapapeles y la carpeta de capturas.',
    match: /(captur|pantallazo|recorte|screenshot|impr\s*pant|print\s*screen|win\s*\+?\s*shift\s*\+?\s*s|portapapeles)/i,
    ps: `
Get-Process SnippingTool,ScreenClippingHost,ScreenSketch | Stop-Process -Force
Ok 'Cerré la herramienta Recortes que estaba colgada'
New-Item -Path 'HKCU:\\Control Panel\\Keyboard' -Force | Out-Null
New-ItemProperty -Path 'HKCU:\\Control Panel\\Keyboard' -Name PrintScreenKeyForSnippingEnabled -Value 1 -PropertyType DWord -Force | Out-Null
Ok 'La tecla Impr Pant vuelve a abrir el recorte'
Remove-ItemProperty -Path 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\TabletPC' -Name DisableSnippingTool
$shots = Join-Path ([Environment]::GetFolderPath('MyPictures')) 'Screenshots'
if (-not (Test-Path $shots)) { New-Item -ItemType Directory -Path $shots -Force | Out-Null; Ok ('Recreé la carpeta de capturas: ' + $shots) } else { Info ('Carpeta de capturas correcta: ' + $shots) }
cmd /c "echo off | clip"
Get-Service -Name 'cbdhsvc*' | ForEach-Object { Restart-Service -Name $_.Name -Force; }
Ok 'Portapapeles reiniciado'
$pkg = Get-AppxPackage -Name Microsoft.ScreenSketch
if ($pkg) { Add-AppxPackage -DisableDevelopmentMode -Register (Join-Path $pkg.InstallLocation 'AppxManifest.xml'); Ok 'Recortes registrada de nuevo' } else { Warn 'Recortes no está instalada: instálala desde Microsoft Store ("Recortes")' }
Info 'Prueba ahora con Win + Shift + S'
`
  },
  {
    id: 'congelado', icon: '🧊', title: 'El equipo se traba o va lento',
    desc: 'Cierra los programas que no responden, limpia temporales viejos y te dice qué está consumiendo memoria.',
    warn: 'Voy a cerrar los programas que estén "No responde". Lo que tuvieran sin guardar se pierde.',
    match: /(se\s+(traba|cuelga|congela|pega|queda)|trabad|congelad|colgad|lent[oa]|lag|no responde)/i,
    ps: `
$hung = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and -not $_.Responding }
if ($hung) { foreach ($p in $hung) { Stop-Process -Id $p.Id -Force; Ok ('Cerré ' + $p.ProcessName + ' (no respondía)') } } else { Info 'No hay programas colgados ahora mismo' }
$n = 0; $lim = (Get-Date).AddDays(-2)
Get-ChildItem -LiteralPath $env:TEMP -Force -Recurse -File | Where-Object { $_.LastWriteTime -lt $lim } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force; if (-not (Test-Path -LiteralPath $_.FullName)) { $n++ } }
Ok ("Borré $n archivos temporales viejos")
$os = Get-CimInstance Win32_OperatingSystem
$pct = [math]::Round((1 - $os.FreePhysicalMemory / $os.TotalVisibleMemorySize) * 100)
Info ("Memoria RAM en uso: $pct %")
Get-Process | Sort-Object WS -Descending | Select-Object -First 5 | ForEach-Object { Info ('  ' + $_.ProcessName + ': ' + [math]::Round($_.WS / 1MB) + ' MB') }
$d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'"
$free = [math]::Round($d.FreeSpace / 1GB)
if ($d.FreeSpace / $d.Size -lt 0.1) { Warn ("Disco $($env:SystemDrive) casi lleno: quedan $free GB. Libera espacio.") } else { Info ("Espacio libre en $($env:SystemDrive): $free GB") }
if ($pct -ge 88) { Warn 'La memoria está al límite: cierra pestañas o programas de la lista de arriba.' }
`
  },
  {
    id: 'explorador', icon: '🗂️', title: 'Barra de tareas, Inicio o Explorador bloqueados',
    desc: 'Reinicia el Explorador de Windows, el menú Inicio y la búsqueda (las ventanas de carpetas se cierran).',
    match: /(barra de tareas|men[uú] (de )?inicio|explorador|escritorio (no|se)|buscador de windows|iconos? (de la barra|desaparec))/i,
    ps: `
Get-Process StartMenuExperienceHost,ShellExperienceHost,SearchHost,SearchApp,TextInputHost | Stop-Process -Force
Ok 'Menú Inicio y búsqueda reiniciados'
Stop-Process -Name explorer -Force
Start-Sleep -Seconds 2
if (-not (Get-Process explorer)) { Start-Process explorer.exe }
Ok 'Explorador de Windows reiniciado'
`
  },
  {
    id: 'office', icon: '📄', title: 'Word, Excel o PowerPoint no abren',
    desc: 'Cierra procesos de Office atascados, quita bloqueos de archivos, desbloquea documentos descargados y restablece la plantilla y los complementos que lo hacen fallar.',
    warn: 'Voy a cerrar Word, Excel y PowerPoint. Guarda antes lo que tengas abierto.',
    match: /(word|excel|power\s*point|pptx?|docx?|xlsx?|office|documento).{0,40}(no (abre|sirve|funciona|carga|inicia|responde)|cuelga|error)|(no (abre|sirve|funciona)).{0,40}(word|excel|power\s*point|office|documento)/i,
    ps: `
$apps = Get-Process WINWORD,EXCEL,POWERPNT
if ($apps) { $apps | Stop-Process -Force; Ok ('Cerré procesos de Office atascados: ' + (($apps | ForEach-Object ProcessName | Sort-Object -Unique) -join ', ')) } else { Info 'No había procesos de Office atascados' }
Start-Sleep -Milliseconds 800
$roots = @([Environment]::GetFolderPath('MyDocuments'), [Environment]::GetFolderPath('Desktop'), (Join-Path $env:USERPROFILE 'Downloads')) | Where-Object { $_ -and (Test-Path $_) }
$locks = 0
foreach ($r in $roots) { Get-ChildItem -LiteralPath $r -Force -Recurse -Depth 3 -File -Filter '~$*' | Where-Object { $_.Length -lt 4096 -and $_.Extension -match '^\\.(doc|xls|ppt)' } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force; $locks++ } }
Ok ("Quité $locks archivos de bloqueo (~$...) que impedían abrir documentos")
$unb = 0
foreach ($r in $roots) { Get-ChildItem -LiteralPath $r -Recurse -Depth 2 -File -Include *.docx,*.doc,*.xlsx,*.xls,*.pptx,*.ppt,*.docm,*.xlsm | ForEach-Object { if (Get-Item -LiteralPath $_.FullName -Stream Zone.Identifier) { Unblock-File -LiteralPath $_.FullName; $unb++ } } }
Ok ("Desbloqueé $unb documentos marcados como 'descargados de Internet'")
foreach ($app in 'Word','Excel','PowerPoint') {
  foreach ($k in 'DisabledItems','StartupItems') { Remove-Item -Path ("HKCU:\\Software\\Microsoft\\Office\\16.0\\$app\\Resiliency\\$k") -Recurse -Force }
}
Ok 'Reactivé los elementos que Office había deshabilitado tras un fallo'
$normal = Join-Path $env:APPDATA 'Microsoft\\Templates\\Normal.dotm'
if (Test-Path $normal) { $bk = Join-Path $env:APPDATA ('Microsoft\\Templates\\Normal.copia-kitsu-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.dotm'); Move-Item -LiteralPath $normal -Destination $bk -Force; Ok 'Plantilla de Word restablecida (guardé copia de la anterior)' }
$c2r = Join-Path $env:CommonProgramFiles 'microsoft shared\\ClickToRun\\OfficeClickToRun.exe'
if (Test-Path $c2r) { Info 'Office está instalado. Si sigue sin abrir, usa "Reparación rápida de Office".' } else { Warn 'No encontré Office instalado en este equipo (¿versión de la Tienda o sin instalar?).' }
Info 'Prueba a abrir tu documento ahora'
`
  },
  {
    id: 'office-reparar', icon: '🧰', title: 'Reparación rápida de Office',
    desc: 'Lanza el reparador oficial de Microsoft Office (tarda unos minutos y pide permiso).',
    warn: 'Se abrirá el reparador de Microsoft Office. Cierra Word, Excel y PowerPoint antes.',
    match: /repara(r|ci[oó]n)?\s+(r[aá]pida\s+de\s+)?office/i,
    ps: `
$c2r = Join-Path $env:CommonProgramFiles 'microsoft shared\\ClickToRun\\OfficeClickToRun.exe'
if (-not (Test-Path $c2r)) { Warn 'No encontré Office (Hacer clic y ejecutar) en este equipo.'; return }
$bits = if ((Get-ItemProperty 'HKLM:\\SOFTWARE\\Microsoft\\Office\\ClickToRun\\Configuration').Platform -eq 'x86') { 'x86' } else { 'x64' }
$cul = (Get-Culture).Name.ToLower()
Start-Process -FilePath $c2r -ArgumentList "scenario=Repair platform=$bits culture=$cul forceappshutdown=True RepairType=QuickRepair DisplayLevel=True"
Ok 'Abrí el reparador de Office: sigue los pasos de su ventana'
`
  },
  {
    id: 'audio', icon: '🔊', title: 'No hay sonido o el micrófono no funciona', admin: true,
    desc: 'Reinicia los servicios de audio de Windows y reactiva los dispositivos de sonido.',
    match: /(sonido|audio|micr[oó]fono|parlantes?|altavoces?|aud[ií]fonos?|no (se )?(oye|escucha))/i,
    ps: `
Restart-Service -Name AudioEndpointBuilder -Force
Restart-Service -Name Audiosrv -Force
Start-Sleep -Seconds 1
if ((Get-Service Audiosrv).Status -eq 'Running') { Ok 'Servicios de audio reiniciados' } else { Warn 'El servicio de audio no arrancó' }
Get-PnpDevice -Class AudioEndpoint | Where-Object { $_.Status -eq 'Error' -or $_.Status -eq 'Unknown' -and $_.Present } | ForEach-Object { Enable-PnpDevice -InstanceId $_.InstanceId -Confirm:$false; Info ('Reactivé: ' + $_.FriendlyName) }
Info 'Si sigue sin sonar, revisa que el dispositivo correcto esté elegido en el icono de volumen'
`
  },
  {
    id: 'red', icon: '🌐', title: 'Internet no funciona o va mal',
    desc: 'Limpia la caché DNS y renueva la conexión. No requiere reiniciar.',
    match: /(internet|wi-?fi|la red|conexi[oó]n|dns|no (carga|abre) (las )?p[aá]ginas)/i,
    ps: `
ipconfig /flushdns | Out-Null; Ok 'Caché DNS limpia'
ipconfig /release | Out-Null; ipconfig /renew | Out-Null; Ok 'Dirección IP renovada'
$ok = Test-Connection -ComputerName 1.1.1.1 -Count 2 -Quiet
if ($ok) { Ok 'Hay conexión a Internet' } else { Warn 'Sigue sin conexión: prueba "Restablecer la red a fondo" o reinicia el router' }
$dns = Resolve-DnsName -Name microsoft.com -Type A
if ($dns) { Ok 'Los nombres de páginas se resuelven bien (DNS correcto)' } elseif ($ok) { Warn 'Hay conexión pero el DNS falla: cambia el DNS a 1.1.1.1 o 8.8.8.8' }
`
  },
  {
    id: 'red-fondo', icon: '🛜', title: 'Restablecer la red a fondo', admin: true,
    desc: 'Reinicia Winsock y la pila TCP/IP. Hay que reiniciar el PC después.',
    warn: 'Tras este arreglo tendrás que reiniciar el PC para que la red vuelva.',
    match: /(restablec|resete|reinici)\w*\s+(la\s+)?red|winsock/i,
    ps: `
netsh winsock reset | Out-Null; Ok 'Winsock restablecido'
netsh int ip reset | Out-Null; Ok 'Pila TCP/IP restablecida'
ipconfig /flushdns | Out-Null; Ok 'Caché DNS limpia'
Warn 'Reinicia el PC para terminar'
`
  },
  {
    id: 'impresora', icon: '🖨️', title: 'La impresora no imprime o la cola está atascada', admin: true,
    desc: 'Detiene la cola de impresión, borra los trabajos atascados y la vuelve a iniciar.',
    match: /(impresora|imprim|cola de impresi[oó]n|spooler)/i,
    ps: `
Stop-Service -Name Spooler -Force
$n = (Get-ChildItem -LiteralPath (Join-Path $env:WINDIR 'System32\\spool\\PRINTERS') -File).Count
Get-ChildItem -LiteralPath (Join-Path $env:WINDIR 'System32\\spool\\PRINTERS') -File | Remove-Item -Force
Start-Service -Name Spooler
if ((Get-Service Spooler).Status -eq 'Running') { Ok ("Cola de impresión reiniciada ($n trabajos atascados borrados)") } else { Warn 'El servicio de impresión no arrancó' }
`
  },
  {
    id: 'iconos', icon: '🖼️', title: 'Iconos o miniaturas dañados',
    desc: 'Reconstruye la caché de iconos y miniaturas (reinicia el Explorador).',
    match: /(iconos? (en blanco|da[ñn]ad|mal|raros)|miniaturas?|cach[eé] de iconos)/i,
    ps: `
Stop-Process -Name explorer -Force
Start-Sleep -Milliseconds 800
$dir = Join-Path $env:LOCALAPPDATA 'Microsoft\\Windows\\Explorer'
Get-ChildItem -LiteralPath $dir -Force -File | Where-Object { $_.Name -like 'iconcache*' -or $_.Name -like 'thumbcache*' } | Remove-Item -Force
Remove-Item -LiteralPath (Join-Path $env:LOCALAPPDATA 'IconCache.db') -Force
Start-Sleep -Milliseconds 500
if (-not (Get-Process explorer)) { Start-Process explorer.exe }
Ok 'Caché de iconos y miniaturas reconstruida'
`
  },
  {
    id: 'tienda', icon: '🛍️', title: 'Microsoft Store o sus apps no abren',
    desc: 'Limpia la caché de la Tienda y vuelve a registrar la aplicación.',
    match: /(microsoft store|la tienda|apps? de (la )?tienda|calculadora no|fotos no abre)/i,
    ps: `
Start-Process -FilePath wsreset.exe -ArgumentList '-i' -WindowStyle Hidden -Wait
Ok 'Caché de Microsoft Store limpia'
Get-AppxPackage -Name Microsoft.WindowsStore | ForEach-Object { Add-AppxPackage -DisableDevelopmentMode -Register (Join-Path $_.InstallLocation 'AppxManifest.xml') }
Ok 'Microsoft Store registrada de nuevo'
`
  },
  {
    id: 'update', icon: '🔄', title: 'Windows Update no descarga o da error', admin: true,
    desc: 'Reinicia los servicios de actualización y vacía su carpeta de descargas (se guarda copia).',
    match: /(windows update|actualizaci[oó]n(es)? de windows|no (se )?actualiza windows)/i,
    ps: `
Stop-Service -Name wuauserv,bits,cryptsvc -Force
$sd = Join-Path $env:WINDIR 'SoftwareDistribution'
if (Test-Path $sd) { Rename-Item -LiteralPath $sd -NewName ('SoftwareDistribution.kitsu-' + (Get-Date -Format 'yyyyMMdd-HHmmss')) -Force; Ok 'Carpeta de descargas de Windows Update renovada' }
Start-Service -Name cryptsvc,bits,wuauserv
Ok 'Servicios de Windows Update reiniciados'
Info 'Abre Configuración > Windows Update y pulsa "Buscar actualizaciones"'
`
  },
  {
    id: 'sistema', icon: '🩺', title: 'Reparar archivos de Windows dañados', admin: true, long: true,
    desc: 'Ejecuta DISM y SFC para reparar archivos del sistema. Tarda entre 10 y 30 minutos.',
    warn: 'Este arreglo tarda de 10 a 30 minutos. Puedes seguir usando el PC mientras tanto.',
    match: /(sfc|dism|archivos (del sistema|de windows) da[ñn]ad|pantallazo azul|reparar windows)/i,
    ps: `
Info 'Reparando la imagen de Windows (DISM)...'
$d = (DISM.exe /Online /Cleanup-Image /RestoreHealth | Out-String)
if ($LASTEXITCODE -eq 0) { Ok 'Imagen de Windows correcta' } else { Warn ('DISM terminó con código ' + $LASTEXITCODE) }
Info 'Comprobando archivos del sistema (SFC)...'
$raw = (sfc.exe /scannow | Out-String) -replace [char]0, ''
if ($raw -match 'did not find any integrity|no encontr') { Ok 'No había archivos dañados' }
elseif ($raw -match 'successfully repaired|repar. correctamente') { Ok 'Se repararon archivos dañados. Reinicia el PC.' }
elseif ($raw -match 'unable to fix|no pudo reparar') { Warn 'Hay archivos que SFC no pudo reparar' }
else { Info 'SFC terminó' }
`
  },
  {
    id: 'hora', icon: '🕒', title: 'La hora o la fecha están mal', admin: true,
    desc: 'Sincroniza el reloj con Internet.',
    match: /(la hora|el reloj|la fecha).{0,25}(mal|incorrect|atrasad|adelantad|desfasad)/i,
    ps: `
Set-Service -Name w32time -StartupType Manual
Start-Service -Name w32time
w32tm /resync /force | Out-Null
if ($LASTEXITCODE -eq 0) { Ok ('Reloj sincronizado: ' + (Get-Date).ToString('dd/MM/yyyy HH:mm:ss')) } else { Warn 'No pude sincronizar: revisa tu conexión a Internet' }
`
  },
  {
    id: 'bluetooth', icon: '🎧', title: 'Bluetooth no conecta', admin: true,
    desc: 'Reinicia el servicio y el adaptador Bluetooth.',
    match: /bluetooth/i,
    ps: `
Restart-Service -Name bthserv -Force
Ok 'Servicio Bluetooth reiniciado'
Get-PnpDevice -Class Bluetooth | Where-Object { $_.Present -and $_.FriendlyName -notmatch 'Enumerator|LE ' -and $_.InstanceId -like 'USB*' } | Select-Object -First 1 | ForEach-Object { Disable-PnpDevice -InstanceId $_.InstanceId -Confirm:$false; Start-Sleep -Seconds 2; Enable-PnpDevice -InstanceId $_.InstanceId -Confirm:$false; Ok ('Adaptador reiniciado: ' + $_.FriendlyName) }
`
  },
  {
    id: 'camara', icon: '📷', title: 'La cámara no funciona', admin: true,
    desc: 'Reinicia el servicio de cámara y comprueba el permiso de acceso.',
    match: /(c[aá]mara|webcam)/i,
    ps: `
Restart-Service -Name FrameServer -Force
Restart-Service -Name FrameServerMonitor -Force
Ok 'Servicio de cámara reiniciado'
$v = (Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\webcam').Value
if ($v -eq 'Deny') { Warn 'El acceso a la cámara está APAGADO: actívalo en Configuración > Privacidad y seguridad > Cámara' } else { Info 'El permiso de cámara está activado' }
Get-PnpDevice -Class Camera,Image | Where-Object { $_.Present } | ForEach-Object { Info ('Cámara: ' + $_.FriendlyName + ' [' + $_.Status + ']') }
`
  },
  {
    id: 'cmd', icon: '🛡️', title: 'Aparecen ventanas negras (CMD) solas',
    desc: 'Busca tareas programadas sospechosas que lanzan comandos desde carpetas ocultas (típico de virus), las desactiva y pide un examen a Windows Defender.',
    warn: 'Voy a DESACTIVAR (no borrar) las tareas programadas sospechosas que encuentre. Podrás reactivarlas desde el Programador de tareas.',
    match: /(ventanas? (negras?|de cmd|de comandos?)|cmd|s[ií]mbolo del sistema|barras? de comandos?|consola).{0,40}(sol[ao]s?|autom[aá]tic|aparece|se abre|parpade)|virus|malware|troyano/i,
    ps: SUSPECT + `
$s = @(Get-SuspectTasks)
if (-not $s.Count) { Ok 'No encontré tareas programadas sospechosas' }
foreach ($t in $s) {
  Disable-ScheduledTask -TaskName $t.Name -TaskPath $t.Path | Out-Null
  $st = (Get-ScheduledTask -TaskName $t.Name -TaskPath $t.Path).State
  if ($st -eq 'Disabled') { Ok ('Desactivé la tarea sospechosa "' + $t.Name + '"') } else { Warn ('No pude desactivar "' + $t.Name + '" (requiere administrador)') }
  Info ('   ejecutaba: ' + $t.Action)
}
$th = @(Get-MpThreatDetection | Where-Object { $_.InitialDetectionTime -gt (Get-Date).AddDays(-14) })
if ($th.Count) { Warn ("Windows Defender registró $($th.Count) detecciones en los últimos 14 días"); Get-MpThreat | Select-Object -First 4 | ForEach-Object { Info ('   ' + $_.ThreatName) } } else { Info 'Defender no registra amenazas recientes' }
$mp = Join-Path $env:ProgramFiles 'Windows Defender\\MpCmdRun.exe'
if (Test-Path $mp) { Start-Process -FilePath $mp -ArgumentList '-Scan','-ScanType','1' -WindowStyle Hidden; Ok 'Lancé un examen rápido de Windows Defender en segundo plano' }
if ($s.Count -or $th.Count) { Warn 'Recomendado: cambia tus contraseñas importantes y ejecuta el "Examen sin conexión" de Seguridad de Windows.' }
`
  }
];

// Diagnóstico de solo lectura: detecta qué arreglos harían falta ahora mismo.
const DIAG = SUSPECT + `
$o = @()
function Add($fix, $msg) { $script:o += [pscustomobject]@{ fix = $fix; msg = $msg } }
$hung = @(Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and -not $_.Responding })
if ($hung.Count) { Add 'congelado' ('Programas que no responden: ' + (($hung | ForEach-Object ProcessName | Sort-Object -Unique) -join ', ')) }
$os = Get-CimInstance Win32_OperatingSystem
$pct = [math]::Round((1 - $os.FreePhysicalMemory / $os.TotalVisibleMemorySize) * 100)
if ($pct -ge 90) { Add 'congelado' ("La memoria RAM está al $pct %") }
$d = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$($env:SystemDrive)'"
if ($d.Size -and ($d.FreeSpace / $d.Size -lt 0.1)) { Add 'congelado' ("Disco $($env:SystemDrive) casi lleno: " + [math]::Round($d.FreeSpace / 1GB) + ' GB libres') }
$zo = @(Get-Process WINWORD,EXCEL,POWERPNT | Where-Object { $_.MainWindowHandle -eq 0 -and $_.StartTime -lt (Get-Date).AddMinutes(-3) })
if ($zo.Count) { Add 'office' ('Procesos de Office atascados en segundo plano: ' + (($zo | ForEach-Object ProcessName | Sort-Object -Unique) -join ', ')) }
if (-not (Get-Process explorer)) { Add 'explorador' 'El Explorador de Windows no está en ejecución' }
if ((Get-Service Audiosrv).Status -ne 'Running') { Add 'audio' 'El servicio de audio de Windows está detenido' }
if ((Get-Service Spooler).Status -ne 'Running' -and (Get-Service Spooler).StartType -ne 'Disabled') { Add 'impresora' 'El servicio de impresión está detenido' }
$jobs = @(Get-ChildItem -LiteralPath (Join-Path $env:WINDIR 'System32\\spool\\PRINTERS') -File)
if ($jobs.Count -and ($jobs | Where-Object { $_.LastWriteTime -lt (Get-Date).AddMinutes(-15) })) { Add 'impresora' ("Hay $($jobs.Count) trabajos de impresión atascados") }
if (-not (Get-Service -Name 'cbdhsvc*' | Where-Object Status -eq 'Running')) { Add 'captura' 'El servicio del portapapeles no está activo' }
if ((Get-ItemProperty 'HKCU:\\Software\\Policies\\Microsoft\\Windows\\TabletPC').DisableSnippingTool -eq 1) { Add 'captura' 'La herramienta Recortes está deshabilitada por una directiva' }
if (-not (Test-Connection -ComputerName 1.1.1.1 -Count 1 -Quiet)) { Add 'red' 'No hay conexión a Internet' }
foreach ($t in @(Get-SuspectTasks)) { Add 'cmd' ('Tarea programada sospechosa "' + $t.Name + '": ' + $t.Action) }
$th = @(Get-MpThreatDetection | Where-Object { $_.InitialDetectionTime -gt (Get-Date).AddDays(-7) })
if ($th.Count) { Add 'cmd' ("Windows Defender detectó amenazas $($th.Count) veces esta semana") }
if (Test-Path 'HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending') { Add '' 'Windows tiene un reinicio pendiente: reinicia el PC cuando puedas' }
$up = (Get-Date) - $os.LastBootUpTime
if ($up.TotalDays -ge 7) { Add '' ('El PC lleva ' + [math]::Floor($up.TotalDays) + ' días sin reiniciarse: reiniciar suele quitar lentitud') }
ConvertTo-Json -InputObject @($o) -Compress
`;

module.exports = function createRepair(ctx) {
  // ctx: send(channel, data), notify(title, body), say(text)
  let busy = false;

  function writeScript(body) {
    const f = path.join(os.tmpdir(), 'kitsu-fix-' + Date.now() + '-' + Math.floor(Math.random() * 1e5) + '.ps1');
    fs.writeFileSync(f, '\ufeff' + HEAD + '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8\n' + body, 'utf8');   // BOM: PowerShell 5.1 lee bien las tildes
    return f;
  }
  const clean = (f) => { try { fs.unlinkSync(f); } catch (e) {} };

  function runPs(body, opts, cb) {
    const timeout = (opts && opts.long) ? 45 * 60 * 1000 : 3 * 60 * 1000;
    if (!(opts && opts.admin)) {
      const f = writeScript(body);
      execFile(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', f],
        { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8' },
        (err, stdout) => { clean(f); cb(err && !stdout ? String(err.message || err).slice(0, 200) : null, stdout || ''); });
      return;
    }
    // Administrador: un único aviso de UAC; la salida va a un archivo que luego leemos.
    const log = path.join(os.tmpdir(), 'kitsu-fix-' + Date.now() + '.log');
    const inner = writeScript('& {\n' + body + '\n} *>&1 | Out-File -LiteralPath \'' + log.replace(/'/g, "''") + '\' -Encoding utf8\n');
    const outer = "try { Start-Process -FilePath '" + PS + "' -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File','\"" + inner + "\"'; 'ELEVATED' } catch { 'CANCELLED' }";
    execFile(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', outer],
      { windowsHide: true, timeout, maxBuffer: 1024 * 1024, encoding: 'utf8' },
      (err, stdout) => {
        let out = '';
        try { out = fs.readFileSync(log, 'utf8').replace(/^\ufeff/, ''); } catch (e) {}
        clean(inner); clean(log);
        if (/CANCELLED/.test(stdout || '') && !out) return cb('Cancelaste el permiso de administrador, así que no cambié nada.', '');
        cb(err && !out ? String(err.message || err).slice(0, 200) : null, out);
      });
  }

  const list = () => FIXES.map((f) => ({ id: f.id, icon: f.icon, title: f.title, desc: f.desc, admin: !!f.admin, long: !!f.long, warn: f.warn || '' }));
  const get = (id) => FIXES.find((f) => f.id === id);
  const find = (text) => FIXES.find((f) => f.match.test(text || '')) || null;

  function run(id, cb) {
    const f = get(id);
    if (!f) { if (cb) cb('No conozco ese arreglo'); return; }
    if (busy) { ctx.send('rp:result', { id, error: 'Ya hay una reparación en curso; espera a que termine.' }); return; }
    busy = true;
    ctx.send('rp:running', { id, title: f.title, long: !!f.long });
    runPs(f.ps, f, (err, out) => {
      busy = false;
      const lines = String(out || '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => /^(OK|··|!!)\s/.test(l));
      const okN = lines.filter((l) => l.startsWith('OK')).length;
      const warnN = lines.filter((l) => l.startsWith('!!')).length;
      ctx.send('rp:result', { id, title: f.title, error: err || '', lines, ok: okN, warns: warnN });
      if (ctx.say) ctx.say(err ? ('No pude terminar "' + f.title + '" 😿') : (warnN ? ('Hice el arreglo, pero revisa los avisos 🧐') : ('¡Listo! Arreglo aplicado: ' + f.title + ' 🛠️')));
      if (cb) cb(err, lines);
    });
  }

  function diagnose(cb) {
    ctx.send('rp:diag', { running: true });
    runPs(DIAG, {}, (err, out) => {
      let issues = [];
      try { const m = String(out).match(/\[[\s\S]*\]|\{[\s\S]*\}/); const j = m ? JSON.parse(m[0]) : []; issues = Array.isArray(j) ? j : [j]; } catch (e) {}
      issues = issues.filter((i) => i && i.msg).map((i) => ({ fix: i.fix || '', msg: i.msg, title: (get(i.fix) || {}).title || '' }));
      ctx.send('rp:diag', { running: false, issues, error: err && !out ? err : '' });
      if (cb) cb(issues);
    });
  }

  return { list, get, find, run, diagnose, isBusy: () => busy };
};
