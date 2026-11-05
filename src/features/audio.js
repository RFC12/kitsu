// Detecta el AUDIO INTERNO del sistema (lo que suena por los altavoces) con el
// medidor de pico de Windows (CoreAudio IAudioMeterInformation). Sin micrófono.
const { execFile } = require('child_process');

// dataFlow: 0 = salida (lo que suena por altavoces/audífonos), 1 = entrada (micrófono, solo nivel)
function buildPS(flow) {
  return `
$ErrorActionPreference='SilentlyContinue';
$code = @"
using System;
using System.Runtime.InteropServices;
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator { int f(); int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppDevice); }
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class MMDeviceEnumeratorComObject { }
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice { int Activate(ref Guid iid, int dwClsCtx, IntPtr p, [MarshalAs(UnmanagedType.IUnknown)] out object i); }
[ComImport, Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioMeterInformation { int GetPeakValue(out float pfPeak); }
public class Meter {
  public static float Peak() {
    var e = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
    IMMDevice dev; if (e.GetDefaultAudioEndpoint(${flow},0,out dev)!=0) return -1f;
    Guid iid = typeof(IAudioMeterInformation).GUID; object o;
    if (dev.Activate(ref iid,1,IntPtr.Zero,out o)!=0) return -1f;
    float p; ((IAudioMeterInformation)o).GetPeakValue(out p); return p;
  }
}
"@;
Add-Type -TypeDefinition $code;
while($true){ try { $v=[Meter]::Peak() } catch { $v=-1 }; Write-Output ($v.ToString("0.0000",[System.Globalization.CultureInfo]::InvariantCulture)); Start-Sleep -Milliseconds 250 }
`;
}

module.exports = function createAudio(ctx) {
  const PS = buildPS(ctx.flow === 1 ? 1 : 0);
  let proc = null, buf = '';
  function start() {
    if (proc || process.platform !== 'win32') return;
    try {
      proc = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS], { windowsHide: true });
      proc.stdout.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) { const l = buf.slice(0, i).trim(); buf = buf.slice(i + 1); const v = parseFloat(l); if (!isNaN(v)) ctx.onPeak(v); }
      });
      proc.on('error', () => { proc = null; });
      proc.on('close', () => { proc = null; });
    } catch { proc = null; }
  }
  function stop() { if (proc) { try { proc.kill(); } catch {} proc = null; } }
  return { start, stop, active: () => !!proc };
};
