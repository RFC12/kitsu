// ApplicationInstallMonitor — detecta apps NUEVAS/eliminadas sin re-escanear todo cada segundo.
// Baseline al iniciar + vigilancia del Menú Inicio (fs.watch, por eventos) + sondeo de respaldo.
// Agrupa ráfagas de instalador con un debounce. Solo procesa DIFERENCIAS.
const fs = require('fs');
const path = require('path');

module.exports = function createMonitor(deps) {
  // deps: { dataFile, scan(cb), onChanges(added, removed), log }
  const log = deps.log || (() => {});
  let known = load();              // { id: item }
  let watchers = [], pollTimer = null, debounceTimer = null, busy = false;

  function load() { try { return JSON.parse(fs.readFileSync(deps.dataFile, 'utf8')) || {}; } catch { return {}; } }
  function save() { try { fs.writeFileSync(deps.dataFile, JSON.stringify(known)); } catch {} }

  function startMenuDirs() {
    const a = process.env.APPDATA, p = process.env.ProgramData;
    return [a && path.join(a, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
            p && path.join(p, 'Microsoft', 'Windows', 'Start Menu', 'Programs')]
      .filter((d) => { try { return d && fs.existsSync(d); } catch { return false; } });
  }

  function baseline(cb) {
    deps.scan((items) => { const m = {}; for (const it of items) m[it.id] = it; known = m; save(); log('AppBaseline', items.length); cb && cb(items); });
  }

  function rescan() {
    if (busy) return; busy = true;
    deps.scan((items) => {
      busy = false;
      const now = {}; for (const it of items) now[it.id] = it;
      const added = [], removed = [];
      for (const id in now) if (!known[id]) added.push(now[id]);
      for (const id in known) if (!now[id]) removed.push(known[id]);
      known = now; save();
      if (added.length || removed.length) { log('AppDiff', '+' + added.length + ' -' + removed.length); deps.onChanges(added, removed); }
    });
  }

  function trigger() { clearTimeout(debounceTimer); debounceTimer = setTimeout(rescan, 3500); }   // ráfagas de instalador

  function start() {
    stop();
    if (process.platform !== 'win32') return;
    baseline(() => {
      for (const d of startMenuDirs()) { try { const w = fs.watch(d, { recursive: true }, () => trigger()); watchers.push(w); } catch {} }
      pollTimer = setInterval(rescan, 5 * 60 * 1000);   // respaldo (registro/instalaciones sin acceso)
      log('AppMonitorStarted', watchers.length + ' watchers');
    });
  }
  function stop() {
    for (const w of watchers) { try { w.close(); } catch {} } watchers = [];
    if (pollTimer) clearInterval(pollTimer); pollTimer = null;
    clearTimeout(debounceTimer);
  }

  // Para pruebas: procesar un conjunto de items como si fuera un escaneo nuevo.
  function _diffAgainst(items) {
    const now = {}; for (const it of items) now[it.id] = it;
    const added = [], removed = [];
    for (const id in now) if (!known[id]) added.push(now[id]);
    for (const id in known) if (!now[id]) removed.push(known[id]);
    return { added, removed };
  }
  function _setKnown(items) { const m = {}; for (const it of items) m[it.id] = it; known = m; }

  return { start, stop, baseline, rescanNow: rescan, getKnown: () => known, _diffAgainst, _setKnown };
};
