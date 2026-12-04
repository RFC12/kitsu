// "Probar modelos en este PC": la MISMA tarea en copias idénticas de un proyecto temporal.
// Mide si acertó, si usó bien las herramientas, cuánto tardó y los tokens por segundo.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { createWorkspace } = require('./workspace');
const { runTask, unloadModel } = require('./agent');
const hw = require('./hw');

const TEMPLATE = path.join(__dirname, 'bench-template');
const TASK = 'La prueba del proyecto falla. Encuentra la función responsable, corrige el fallo SIN modificar las pruebas y ejecuta la prueba (npm test o node --test) para verificarlo. Enséñame qué comando usaste y su código de salida.';

function copyDir(a, b) {
  fs.mkdirSync(b, { recursive: true });
  for (const e of fs.readdirSync(a, { withFileTypes: true })) {
    const s = path.join(a, e.name), d = path.join(b, e.name);
    if (e.isDirectory()) copyDir(s, d); else fs.writeFileSync(d, fs.readFileSync(s));   // readFileSync funciona dentro de app.asar
  }
}
const hashDir = (dir) => {
  const h = crypto.createHash('sha256');
  for (const f of fs.readdirSync(dir).sort()) h.update(f).update(fs.readFileSync(path.join(dir, f)));
  return h.digest('hex');
};

/**
 * opts: { models: [{name, size, ctx}], hwInfo, dataFile, onEvent, signal, nodeShim, keepAlive, numThread, isGaming, maxSteps }
 */
async function run(opts) {
  const emit = (ev) => { try { opts.onEvent && opts.onEvent(ev); } catch (e) {} };
  const base = path.join(os.tmpdir(), 'kitsu-bench', String(Date.now()));
  const results = [];
  const info = opts.hwInfo || await hw.probe();
  for (const m of opts.models) {
    if (opts.signal && opts.signal.aborted) break;
    const f = hw.fit(m.size, info, 8192);
    if (f.where === 'no') { const r = { model: m.name, skipped: true, reason: 'No cabe en la memoria libre ahora (' + hw.fmt(f.need) + ' necesarios)' }; results.push(r); emit({ type: 'bench-result', result: r }); continue; }
    const dir = path.join(base, m.name.replace(/[^\w.-]+/g, '_'));
    copyDir(TEMPLATE, dir);
    const testHash = hashDir(path.join(dir, 'test'));
    emit({ type: 'bench-start', model: m.name, dir, fit: f });
    const ws = createWorkspace(dir, { confirm: async () => false, nodeShim: opts.nodeShim, onEvent: (e) => emit({ type: 'bench-event', model: m.name, ev: e }) });
    const numCtx = hw.recommendCtx(m.size, info, 8192, m.ctx || 32768);
    let rep;
    const t0 = Date.now();
    try {
      rep = await runTask({ ws, model: m.name, task: TASK, numCtx, keepAlive: opts.keepAlive || '5m', numThread: opts.numThread, maxSteps: opts.maxSteps || 24, signal: opts.signal, isGaming: opts.isGaming,
        onEvent: (e) => { if (e.type !== 'delta' && e.type !== 'think') emit({ type: 'bench-event', model: m.name, ev: e }); } });
    } catch (e) { rep = { status: 'error', error: e.message, ms: Date.now() - t0, commands: [] }; }
    // Verificación independiente: Kitsu ejecuta la prueba por su cuenta y comprueba que no tocaron las pruebas.
    const check = await ws.execShell('node --test', 120, { quiet: true });
    const testsUnchanged = hashDir(path.join(dir, 'test')) === testHash;
    const fixed = /1\s*-\s*percent\s*\/\s*100|percent\s*\/\s*100|\(100\s*-\s*percent\)/.test(fs.readFileSync(path.join(dir, 'src', 'cart.js'), 'utf8'));
    const solved = check.exitCode === 0 && testsUnchanged;
    const cmds = rep.commands || [];
    const searchedOrRead = (rep.transcript || []).some((x) => /search_code|read_file|find_files/.test(x.content || '')) || (rep.toolCalls || 0) > 1;
    const toolScore = rep.toolCalls ? rep.validCalls / rep.toolCalls : 0;
    const r = {
      model: m.name, solved, fixed, testsUnchanged, exitCode: check.exitCode, verifiedByModel: !!rep.verified,
      ranTests: cmds.some((c) => /test/.test(c.command)), toolScore: Math.round(toolScore * 100), toolCalls: rep.toolCalls || 0, invalidCalls: rep.invalidCalls || 0,
      toolsOk: toolScore >= 0.75 && cmds.length > 0 && searchedOrRead, mode: rep.mode || '', steps: rep.steps || 0,
      ms: rep.ms || (Date.now() - t0), tps: Math.round((rep.tps || 0) * 10) / 10, status: rep.status, numCtx, where: f.where, error: rep.error || '',
      summary: String(rep.summary || '').slice(0, 300), diff: String(rep.diff || '').slice(0, 3000)
    };
    results.push(r);
    emit({ type: 'bench-result', result: r });
    await unloadModel(m.name);   // libera la memoria antes del siguiente
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
  const ok = results.filter((r) => r.solved);
  const best = ok.sort((a, b) => a.ms - b.ms)[0] || null;
  const out = { when: new Date().toISOString(), hardware: info.summary, hw: { ram: info.ram, vram: info.vram, gpu: info.gpuName, cpu: info.cpu }, task: TASK, results, recommended: best ? best.model : '' };
  if (opts.dataFile) { try { fs.mkdirSync(path.dirname(opts.dataFile), { recursive: true }); fs.writeFileSync(opts.dataFile, JSON.stringify(out, null, 2)); } catch (e) {} }
  emit({ type: 'bench-done', data: out });
  return out;
}

module.exports = { run, TASK, TEMPLATE };
