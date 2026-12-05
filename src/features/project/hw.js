// Diagnóstico de hardware para elegir modelo: CPU, RAM, GPU (VRAM dedicada vs memoria compartida) y disco.
'use strict';
const os = require('os');
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const GB = 1024 ** 3;
const PS_FILE = path.join(__dirname, 'hw-probe.ps1');

function run(file, args, timeout = 25000) {
  return new Promise((resolve) => {
    let tries = 0;
    const go = () => execFile(file, args, { windowsHide: true, timeout, maxBuffer: 8 * 1024 * 1024 }, (err, stdout) => {
      if (err && err.code === 'EBUSY' && tries++ < 8) return setTimeout(go, 900);   // la "puerta" de PowerShell de Kitsu está ocupada
      resolve(err && !stdout ? '' : String(stdout || ''));
    });
    go();
  });
}

function modelsDir() {
  return process.env.OLLAMA_MODELS || path.join(os.homedir(), '.ollama', 'models');
}

async function nvidiaSmi() {
  const out = await run('nvidia-smi', ['--query-gpu=name,memory.total,memory.used,memory.free,utilization.gpu', '--format=csv,noheader,nounits'], 8000);
  return out.split(/\r?\n/).filter(Boolean).map((l) => {
    const [name, total, used, free, util] = l.split(',').map((s) => s.trim());
    return { name, vramTotal: +total * 1024 ** 2, vramUsed: +used * 1024 ** 2, vramFree: +free * 1024 ** 2, util: +util, measured: true };
  }).filter((g) => g.name);
}

async function probe() {
  const info = {
    when: new Date().toISOString(), platform: process.platform, host: os.hostname(),
    cpu: { name: (os.cpus()[0] || {}).model || '', cores: 0, threads: (os.cpus() || []).length },
    ram: { total: os.totalmem(), free: os.freemem() },
    gpus: [], disk: { path: modelsDir(), free: 0, total: 0 }, notes: []
  };
  if (process.platform === 'win32') {
    let script = '';
    try { script = fs.readFileSync(PS_FILE, 'utf8'); } catch (e) {}
    if (script) {
      const enc = Buffer.from(script.replace(/^﻿/, ''), 'utf16le').toString('base64');
      const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', enc], 40000);
      try {
        const j = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
        if (j.cpu) info.cpu = { name: j.cpu.name || info.cpu.name, cores: j.cpu.cores || 0, threads: j.cpu.threads || info.cpu.threads, mhz: j.cpu.mhz || 0 };
        if (j.ram && j.ram.total) info.ram = { total: j.ram.total, free: j.ram.free };
        if (Array.isArray(j.gpus)) info.gpus = j.gpus.map((g) => ({ name: g.name, vramTotal: g.dedicated || 0, sharedMax: g.shared || 0, driver: g.driver || '', measured: !!g.fromRegistry, source: g.fromRegistry ? 'registro del controlador' : 'WMI (máx. 4 GB fiable)' }));
        if (j.disk) info.disk = { path: j.disk.path || info.disk.path, free: j.disk.free || 0, total: j.disk.total || 0 };
      } catch (e) { info.notes.push('No pude leer el diagnóstico de PowerShell.'); }
    }
  }
  // NVIDIA: VRAM medida en vivo (total / usada / libre)
  const nv = await nvidiaSmi();
  for (const g of nv) {
    const m = info.gpus.find((x) => x.name && g.name && x.name.toLowerCase().includes(g.name.toLowerCase().replace(/^nvidia\s+/, '')));
    if (m) Object.assign(m, { vramTotal: g.vramTotal, vramUsed: g.vramUsed, vramFree: g.vramFree, util: g.util, measured: true, source: 'nvidia-smi (medido)' });
    else info.gpus.push({ ...g, source: 'nvidia-smi (medido)' });
  }
  if (!info.disk.free) {
    try { const st = fs.statfsSync(fs.existsSync(info.disk.path) ? info.disk.path : os.homedir()); info.disk.free = st.bavail * st.bsize; info.disk.total = st.blocks * st.bsize; } catch (e) {}
  }
  // Memoria compartida de GPU en Windows: hasta la mitad de la RAM (la usa la GPU si se queda sin VRAM, mucho más lenta).
  for (const g of info.gpus) if (!g.sharedMax && process.platform === 'win32') g.sharedMax = Math.floor(info.ram.total / 2);
  const best = info.gpus.filter((g) => !/microsoft basic|remote|virtual|parsec|meta virtual/i.test(g.name)).sort((a, b) => (b.vramTotal || 0) - (a.vramTotal || 0))[0];
  info.vram = best ? (best.vramTotal || 0) : 0;
  info.vramFree = best ? (best.vramFree != null ? best.vramFree : best.vramTotal || 0) : 0;
  info.gpuName = best ? best.name : '';
  info.summary = summarize(info);
  return info;
}

function fmt(b) { return b >= GB ? (b / GB).toFixed(b >= 10 * GB ? 0 : 1) + ' GB' : Math.round(b / 1024 ** 2) + ' MB'; }
function summarize(i) {
  return `${i.cpu.name || 'CPU'} (${i.cpu.cores || '?'} núcleos / ${i.cpu.threads} hilos) · RAM ${fmt(i.ram.total)} (${fmt(i.ram.free)} libres)` +
    (i.gpuName ? ` · GPU ${i.gpuName} con ${fmt(i.vram)} dedicados` : ' · sin GPU dedicada detectada') + ` · disco libre ${fmt(i.disk.free)}`;
}

// ¿Cómo correrá un modelo de este tamaño aquí? 'gpu' (rápido), 'mixto' (GPU + RAM), 'cpu' (lento), 'no' (no cabe)
function fit(sizeBytes, hw, numCtx = 8192) {
  if (!sizeBytes || !hw) return { where: '?', label: 'sin datos' };
  const need = sizeBytes * 1.12 + (numCtx / 8192) * 0.9 * GB;   // pesos + caché KV aproximada
  const vram = hw.vramFree || hw.vram || 0;
  const ram = hw.ram ? hw.ram.free : os.freemem();
  if (vram && need <= vram * 0.95) return { where: 'gpu', label: 'Cabe entero en la GPU · rápido', need };
  if (vram && need <= vram + ram * 0.8) return { where: 'mixto', label: 'Parte GPU + parte RAM · velocidad media', need };
  if (need <= ram * 0.85) return { where: 'cpu', label: 'Solo CPU/RAM · lento', need };
  return { where: 'no', label: 'No cabe en la memoria libre ahora', need };
}

// Contexto recomendado según memoria libre después de cargar el modelo
function recommendCtx(sizeBytes, hw, wanted = 16384, modelMax = 32768) {
  const vram = hw ? (hw.vramFree || hw.vram || 0) : 0;
  const ram = hw && hw.ram ? hw.ram.free : os.freemem();
  const spare = Math.max(0, vram - sizeBytes * 1.1) + Math.max(0, ram - 2 * GB) * 0.4;
  let ctx = 4096;
  for (const c of [8192, 12288, 16384, 24576, 32768]) if (spare >= (c / 8192) * 0.9 * GB) ctx = c;
  return Math.max(2048, Math.min(ctx, wanted, modelMax || 32768));
}

module.exports = { probe, fit, recommendCtx, fmt, modelsDir, GB, nvidiaSmi };
