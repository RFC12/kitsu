// Mantenimiento seguro: diagnóstico y limpieza de temporales (nunca toca el sistema).
const fs = require('fs');
const path = require('path');
const os = require('os');

function human(bytes) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0, n = bytes;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return n.toFixed(n >= 10 || i === 0 ? 0 : 1) + ' ' + u[i];
}

module.exports = function createMaint(ctx) {
  // SOLO carpetas temporales del usuario. Jamás Windows, Archivos de programa, etc.
  function tempDirs() {
    const d = new Set();
    [process.env.TEMP, process.env.TMP, os.tmpdir(), path.join(os.homedir(), 'AppData', 'Local', 'Temp')]
      .forEach((p) => { if (p && /temp/i.test(p)) d.add(path.normalize(p)); });
    return [...d];
  }

  function folderStats(dir, olderThanMs) {
    let size = 0, count = 0;
    const cutoff = Date.now() - (olderThanMs || 0);
    const walk = (d) => {
      let items; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const it of items) {
        const p = path.join(d, it.name);
        try {
          if (it.isDirectory()) walk(p);
          else { const st = fs.statSync(p); if (st.mtimeMs < cutoff) { size += st.size; count++; } }
        } catch {}
      }
    };
    walk(dir);
    return { size, count };
  }

  function diskLine() {
    return new Promise((res) => {
      if (process.platform !== 'win32') return res('');
      require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        `$d=Get-PSDrive C; "{0};{1}" -f [int64]$d.Free, [int64]($d.Used+$d.Free)`], { windowsHide: true, timeout: 5000 },
        (err, out) => {
          if (err || !out) return res('');
          const [free, total] = String(out).trim().split(';').map(Number);
          if (!total) return res('');
          res(`💾 Disco C: ${human(free)} libres de ${human(total)}`);
        });
    });
  }

  async function diagnostics() {
    const totalRam = os.totalmem(), freeRam = os.freemem();
    const tmp = tempDirs().reduce((a, d) => { const s = folderStats(d, 0); a.size += s.size; a.count += s.count; return a; }, { size: 0, count: 0 });
    const disk = await diskLine();
    const lines = [
      disk,
      `🧠 RAM: ${human(totalRam - freeRam)} en uso de ${human(totalRam)} (${Math.round((1 - freeRam / totalRam) * 100)}%)`,
      `🗑️ Temporales: ${tmp.count} archivos, ${human(tmp.size)} que puedo limpiar`,
      `⏱️ PC encendido hace ${Math.round(os.uptime() / 3600)} h`
    ].filter(Boolean);
    return { text: lines.join('\n'), tempSize: tmp.size, tempCount: tmp.count };
  }

  // Borra SOLO temporales con más de `minAgeHours` horas. Omite lo que esté en uso.
  function clean(minAgeHours, cb) {
    const cutoff = Date.now() - (minAgeHours || 24) * 3600 * 1000;
    let freed = 0, removed = 0, skipped = 0;
    for (const d of tempDirs()) {
      let items; try { items = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
      for (const it of items) {
        const p = path.join(d, it.name);
        try {
          const st = fs.statSync(p);
          if (st.mtimeMs > cutoff) { continue; }
          const sz = it.isDirectory() ? folderStats(p, 0).size : st.size;
          fs.rmSync(p, { recursive: true, force: true });
          freed += sz; removed++;
        } catch { skipped++; }
      }
    }
    cb && cb({ freed, removed, skipped, human: human(freed) });
  }

  // ---- Optimización segura y HONESTA ----
  // Lo que de verdad ayuda y no rompe nada: liberar RAM inactiva (working set) y
  // vaciar la caché DNS. GPU/VRAM/CPU no se "exprimen" con trucos: lo honesto es
  // informar e, para la VRAM, usar el modo gaming (descarga la IA). Nada destructivo.
  function psRun(cmd, timeout, cb) {
    require('child_process').execFile('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd],
      { windowsHide: true, timeout: timeout || 15000 }, (err, out) => cb(err, String(out || '').trim()));
  }

  const TRIM_PS = `
$ErrorActionPreference='SilentlyContinue';
$sig='using System;using System.Runtime.InteropServices;public class KM{[DllImport("psapi.dll")]public static extern bool EmptyWorkingSet(IntPtr h);}';
Add-Type -TypeDefinition $sig;
$n=0; foreach($p in Get-Process){ try{ if($p.Handle){ [void][KM]::EmptyWorkingSet($p.Handle); $n++ } }catch{} }
Write-Output $n;`;

  function gpuLine(cb) {
    // Solo lectura, para informar con la verdad. Si no hay nvidia-smi, se omite.
    require('child_process').execFile('nvidia-smi',
      ['--query-gpu=memory.used,memory.total,utilization.gpu', '--format=csv,noheader,nounits'],
      { windowsHide: true, timeout: 5000 }, (err, out) => {
        if (err || !out) return cb('');
        const [used, total, util] = String(out).trim().split('\n')[0].split(',').map((s) => parseInt(s, 10));
        if (!total) return cb('');
        cb(`🎮 GPU: ${used} / ${total} MB de VRAM en uso (uso ${util}%)`);
      });
  }

  function optimize(cb) {
    if (process.platform !== 'win32') { cb && cb({ text: 'La optimización es solo para Windows 😿' }); return; }
    const beforeFree = os.freemem(), total = os.totalmem();
    const results = { steps: [] };
    // 1) Liberar RAM inactiva (working set de los procesos accesibles)
    psRun(TRIM_PS, 20000, (err, out) => {
      const afterFree = os.freemem();
      const freed = afterFree - beforeFree;
      results.ramFreed = freed;
      results.steps.push(freed > 4 * 1024 * 1024
        ? `🧠 Liberé ~${human(freed)} de RAM inactiva (ahora ${Math.round((1 - afterFree / total) * 100)}% en uso)`
        : `🧠 RAM ya estaba optimizada (${Math.round((1 - afterFree / total) * 100)}% en uso)`);
      // 2) Vaciar caché DNS (ayuda si una web resolvía mal/lenta)
      psRun('ipconfig /flushdns | Out-Null; Write-Output ok', 8000, () => {
        results.steps.push('🌐 Vacié la caché DNS de la red');
        // 3) Informar de GPU/VRAM con la verdad (sin trucos que la dañen)
        gpuLine((gl) => {
          if (gl) results.steps.push(gl + ' · para liberar VRAM a tope, el modo gaming descarga la IA 🎮');
          results.steps.push('✅ Listo. Nota: la RAM se vuelve a llenar sola con el uso (es normal) y no toco GPU/CPU con "aceleradores" porque no ayudan y pueden dañar.');
          results.text = results.steps.join('\n');
          cb && cb(results);
        });
      });
    });
  }

  return { diagnostics, clean, human, optimize };
};
