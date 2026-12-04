# Diagnóstico de IA local para Kitsu (solo lectura). Devuelve JSON con CPU, RAM, GPU (VRAM dedicada y compartida) y disco.
# Se puede ejecutar a mano:  powershell -ExecutionPolicy Bypass -File hw-probe.ps1
$ErrorActionPreference = 'SilentlyContinue'
$o = [ordered]@{}
$p = Get-CimInstance Win32_Processor | Select-Object -First 1
$o.cpu = @{ name = ($p.Name -replace '\s+', ' ').Trim(); cores = [int]$p.NumberOfCores; threads = [int]$p.NumberOfLogicalProcessors; mhz = [int]$p.MaxClockSpeed }
$os = Get-CimInstance Win32_OperatingSystem
$o.ram = @{ total = [int64]$os.TotalVisibleMemorySize * 1024; free = [int64]$os.FreePhysicalMemory * 1024 }
$gpus = @()
$cls = 'HKLM:\SYSTEM\CurrentControlSet\Control\Class\{4d36e968-e325-11ce-bfc1-08002be10318}'
$regs = Get-ChildItem $cls | Where-Object { $_.PSChildName -match '^\d{4}$' } | ForEach-Object { Get-ItemProperty $_.PSPath }
foreach ($v in Get-CimInstance Win32_VideoController) {
  $ded = [int64]0; $fromReg = $false
  $r = $regs | Where-Object { $_.DriverDesc -eq $v.Name } | Select-Object -First 1
  if ($r) {
    $q = $r.'HardwareInformation.qwMemorySize'
    if ($q) { $ded = [int64]$q; $fromReg = $true }
    elseif ($r.'HardwareInformation.MemorySize') { $m = $r.'HardwareInformation.MemorySize'; if ($m -is [byte[]]) { $ded = [BitConverter]::ToUInt32($m, 0) } else { $ded = [int64]$m }; $fromReg = $true }
  }
  if (-not $ded -and $v.AdapterRAM) { $ded = [int64][uint32]$v.AdapterRAM }
  $gpus += @{ name = $v.Name; dedicated = $ded; shared = [int64]([int64]$os.TotalVisibleMemorySize * 1024 / 2); driver = $v.DriverVersion; fromRegistry = $fromReg }
}
$o.gpus = $gpus
$md = $env:OLLAMA_MODELS; if (-not $md) { $md = Join-Path $env:USERPROFILE '.ollama\models' }
$drv = (Split-Path -Qualifier $md)
$ld = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$drv'"
$o.disk = @{ path = $md; free = [int64]$ld.FreeSpace; total = [int64]$ld.Size }
$o | ConvertTo-Json -Depth 5 -Compress
