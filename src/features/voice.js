// Reconocimiento de voz LOCAL de Windows (offline, sin descargas), en español.
// 1º intenta System.Speech (SAPI clásico). Si tu Windows no lo tiene (típico en Win11),
// usa el motor MODERNO WinRT/OneCore (p. ej. es-MX), que sí viene con el idioma instalado.
// Verificado en Windows 11 (PowerShell 5.1): __READY__es-MX con el motor WinRT.
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// Guion del motor (una línea por elemento; ojo: hay un backtick en IAsyncOperation`1).
const ENGINE = [
  "$ErrorActionPreference='SilentlyContinue'",
  // ---- 1) System.Speech (SAPI) si hay algún reconocedor instalado ----
  "$useSapi=$false; $recs=$null",
  "try { Add-Type -AssemblyName System.Speech; $recs=[System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers(); if($recs -and $recs.Count -gt 0){ $useSapi=$true } } catch {}",
  "if($useSapi){",
  "  $ri=$recs | Where-Object { $_.Culture.Name -like 'es*' } | Select-Object -First 1",
  "  if(-not $ri){ $ri=$recs | Select-Object -First 1 }",
  "  $rec=New-Object System.Speech.Recognition.SpeechRecognitionEngine $ri.Id",
  "  try{ $rec.SetInputToDefaultAudioDevice() }catch{ Write-Output '__NOMIC__'; exit }",
  "  $rec.LoadGrammar((New-Object System.Speech.Recognition.DictationGrammar))",
  "  Write-Output ('__READY__'+$ri.Culture.Name)",
  "  while($true){ try{ $r=$rec.Recognize([TimeSpan]::FromSeconds(12)) }catch{ $r=$null }; if($r){ Write-Output ('HEARD:'+$r.Text) } }",
  "  exit",
  "}",
  // ---- 2) Motor moderno WinRT/OneCore (Windows 10/11 con paquete de voz) ----
  "try {",
  "  [void][Windows.Media.SpeechRecognition.SpeechRecognizer,Windows.Media.SpeechRecognition,ContentType=WindowsRuntime]",
  "  [void][Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]",
  "  [void][System.Reflection.Assembly]::Load('System.Runtime.WindowsRuntime, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089')",
  "  $asTaskOp=([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]",
  "  function AwaitOp($op,$t){ $task=$asTaskOp.MakeGenericMethod($t).Invoke($null,@($op)); [void]$task.Wait(25000); $task.Result }",
  "  $sup=[Windows.Media.SpeechRecognition.SpeechRecognizer]::SupportedTopicLanguages",
  "  $lang=$sup | Where-Object { $_.LanguageTag -like 'es*' } | Select-Object -First 1",
  "  if(-not $lang){ $lang=$sup | Select-Object -First 1 }",
  "  if(-not $lang){ Write-Output '__NOENGINE__'; exit }",
  "  $rec=New-Object Windows.Media.SpeechRecognition.SpeechRecognizer $lang",
  "  try{ $rec.Timeouts.InitialSilenceTimeout=[TimeSpan]::FromSeconds(10); $rec.Timeouts.BabbleTimeout=[TimeSpan]::FromSeconds(6); $rec.Timeouts.EndSilenceTimeout=[TimeSpan]::FromMilliseconds(700) }catch{}",
  "  $rc=AwaitOp ($rec.CompileConstraintsAsync()) ([Windows.Media.SpeechRecognition.SpeechRecognitionCompilationResult])",
  "  if($rc.Status -ne [Windows.Media.SpeechRecognition.SpeechRecognitionResultStatus]::Success){ Write-Output '__NOENGINE__'; exit }",
  "  Write-Output ('__READY__'+$lang.LanguageTag)",
  "  $RT=[Windows.Media.SpeechRecognition.SpeechRecognitionResult]",
  "  $Rej=[Windows.Media.SpeechRecognition.SpeechRecognitionConfidence]::Rejected",
  "  $OK=[Windows.Media.SpeechRecognition.SpeechRecognitionResultStatus]::Success",
  "  while($true){",
  "    try{ $res=AwaitOp ($rec.RecognizeAsync()) $RT; if($res -and $res.Status -eq $OK -and $res.Text -and $res.Confidence -ne $Rej){ Write-Output ('HEARD:'+$res.Text) } }catch{ Start-Sleep -Milliseconds 300 }",
  "  }",
  "} catch { Write-Output '__NOENGINE__' }"
].join("\n");

// Windows PowerShell 5.1 (System32): es el que trae proyección WinRT. PowerShell 7 NO la tiene.
function ps51() {
  const win = process.env.windir || process.env.SystemRoot || 'C:\\Windows';
  const p = path.join(win, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  try { if (fs.existsSync(p)) return p; } catch {}
  return 'powershell.exe';
}

module.exports = function createVoice(ctx) {
  let proc = null, buf = '', scriptPath = '', usingNative = false;
  function writeScript() {
    try { scriptPath = path.join(os.tmpdir(), 'kitsu_voice_engine.ps1'); fs.writeFileSync(scriptPath, ENGINE, 'utf8'); return true; }
    catch { return false; }
  }
  // Ayudante nativo kitsu-stt.exe (motor moderno WinRT): preferido si está presente.
  function nativeExe() {
    try { const p = ctx.sttPath && ctx.sttPath(); if (p && fs.existsSync(p)) return p; } catch {}
    return '';
  }
  function wire() {
    proc.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); onLine(line); }
    });
    proc.on('error', () => { proc = null; });
  }
  function start() {
    if (proc || process.platform !== 'win32') return;
    const exe = nativeExe();
    if (exe) {
      try {
        usingNative = true;
        proc = execFile(exe, [(ctx.lang && ctx.lang()) || 'es-ES'], { windowsHide: true, maxBuffer: 1024 * 1024 });
        wire();
        // si el ayudante nativo se cierra o no tiene motor, caemos al método PowerShell
        proc.on('close', () => { proc = null; if (usingNative) { usingNative = false; startPs(); } });
        return;
      } catch { proc = null; usingNative = false; }
    }
    startPs();
  }
  function startPs() {
    if (proc || process.platform !== 'win32') return;
    if (!writeScript()) { ctx.onStatus('noengine'); return; }
    try {
      proc = execFile(ps51(), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], { windowsHide: true, maxBuffer: 1024 * 1024 });
      wire();
      proc.on('close', () => { proc = null; });
    } catch { proc = null; }
  }
  function stop() { usingNative = false; if (proc) { try { proc.kill(); } catch {} proc = null; } }
  function onLine(l) {
    if (!l) return;
    if (l === '__NOENGINE__') ctx.onStatus('noengine');
    else if (l === '__NOMIC__') ctx.onStatus('nomic');
    else if (l.startsWith('__READY__')) ctx.onStatus('ready', l.slice('__READY__'.length));
    else if (l.startsWith('HEARD:')) ctx.onHeard(l.slice(6));
  }
  return { start, stop, active: () => !!proc };
};
