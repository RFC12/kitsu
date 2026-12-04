// Limpieza profunda con Tron (https://github.com/bmrf/tron — software libre de terceros).
// Kitsu NO incluye Tron: descarga el paquete OFICIAL de bmrf.org, comprueba su SHA-256 contra
// la lista oficial, lo extrae y lo lanza con el perfil elegido. El avance se lee del log de Tron.
const { spawn, execFile } = require('child_process');
const crypto = require('crypto');
const path = require('path');
const fs = require('fs');
const os = require('os');

const REPO = 'https://bmrf.org/repos/tron/';
const PS = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

const STAGES = [
  { n: 0, key: 'prep', name: 'Preparación', what: 'Punto de restauración, copia del registro, cierra procesos maliciosos (rkill), TDSSKiller y Stinger.' },
  { n: 1, key: 'tempclean', name: 'Limpieza de temporales', what: 'Temporales, cachés de navegadores y de Windows Update.' },
  { n: 2, key: 'de-bloat', name: 'Quitar bloatware', what: 'Programas preinstalados del fabricante, barras y apps innecesarias.' },
  { n: 3, key: 'disinfect', name: 'Desinfección', what: 'Malwarebytes, AdwCleaner y Kaspersky Virus Removal Tool.' },
  { n: 4, key: 'repair', name: 'Reparación', what: 'SFC, DISM, chkdsk, red y asociaciones de archivos.' },
  { n: 5, key: 'patch', name: 'Actualizaciones', what: '7-Zip y Windows Update.' },
  { n: 6, key: 'optimize', name: 'Optimización', what: 'Archivo de paginación y desfragmentado (solo discos mecánicos).' },
  { n: 7, key: 'wrap-up', name: 'Cierre', what: 'Resumen de lo hecho y limpieza final.' },
  { n: 8, key: 'custom', name: 'Scripts propios', what: 'Scripts personalizados, si hay.' }
];

// Opciones visibles -> parámetros reales de tron.bat
const OPTIONS = [
  { id: 'disinfect', label: 'Buscar y eliminar virus, troyanos y adware', hint: 'Malwarebytes + AdwCleaner + Kaspersky KVRT', safe: true, full: true, off: '-sa' },
  { id: 'dism', label: 'Reparar y compactar componentes de Windows', hint: 'SFC y DISM', safe: true, full: true, off: '-sdc' },
  { id: 'power', label: 'Conservar mi plan de energía actual', hint: 'Si lo desmarcas, Tron lo restablece al de Windows', safe: true, full: true, on: '-p' },
  { id: 'telemetry', label: 'Eliminar la telemetría de Windows (en vez de solo apagarla)', hint: 'Más agresivo', safe: false, full: true, off: '-str' },
  { id: 'debloat', label: 'Desinstalar bloatware del fabricante y apps preinstaladas', hint: 'Puede quitar apps que uses: revisa antes', safe: false, full: true, off: '-sdb' },
  { id: 'onedrive', label: 'Quitar OneDrive si no se usa', hint: '', safe: false, full: true, off: '-sor' },
  { id: 'wupdate', label: 'Instalar actualizaciones de Windows', hint: 'Alarga bastante el proceso', safe: false, full: true, off: '-swu' },
  { id: 'eventlogs', label: 'Vaciar los registros de eventos', hint: 'Se guarda copia antes', safe: false, full: true, off: '-se' },
  { id: 'pagefile', label: 'Restablecer el archivo de paginación', hint: '', safe: false, full: true, off: '-spr' },
  { id: 'defrag', label: 'Desfragmentar (solo discos mecánicos)', hint: 'En SSD se omite solo', safe: false, full: true, off: '-sd' },
  { id: 'reboot', label: 'Reiniciar el PC al terminar', hint: '', safe: false, full: false, on: '-r' },
  { id: 'dry', label: 'Solo simulación (no cambia nada)', hint: 'Recorre todas las etapas sin ejecutar', safe: false, full: false, on: '-d' }
];

module.exports = function createTron(ctx) {
  // ctx: send(channel, data), say(text), notify(title, body)
  const base = path.join(os.homedir(), 'kitsu-tools', 'tron');
  let downloading = null, watch = null, runState = { running: false };

  function findBat(dir, depth) {
    try {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isFile() && e.name.toLowerCase() === 'tron.bat') return p;
        if (e.isDirectory() && (depth || 0) < 3) { const r = findBat(p, (depth || 0) + 1); if (r) return r; }
      }
    } catch (e) {}
    return null;
  }
  function meta() { try { return JSON.parse(fs.readFileSync(path.join(base, 'kitsu-tron.json'), 'utf8')); } catch (e) { return {}; } }
  function status() {
    const bat = findBat(base);
    const m = meta();
    return { installed: !!bat, bat: bat || '', version: m.version || '', verified: !!m.verified, file: m.file || '', stages: STAGES, options: OPTIONS, running: !!runState.running, waiting: !!runState.waiting, downloading: !!downloading };
  }

  async function latest() {
    const html = await (await fetch(REPO, { signal: AbortSignal.timeout(20000) })).text();
    const names = [...html.matchAll(/href="([^"]*Tron[^"]*?\.exe)"/gi)].map((m) => decodeURIComponent(m[1].split('/').pop()));
    if (!names.length) throw new Error('No encontré el paquete en el repositorio oficial');
    names.sort();
    const file = names[names.length - 1];
    const sums = await (await fetch(REPO + 'sha256sums.txt', { signal: AbortSignal.timeout(20000) })).text();
    const ver = (file.match(/v(\d+\.\d+\.\d+)/) || [])[1] || '';
    let hash = '';
    const lines = sums.split(/\r?\n/).filter((l) => /[0-9a-f]{64}/i.test(l));
    const hit = lines.reverse().find((l) => l.includes(file)) || lines.find((l) => ver && l.includes(ver)) || (lines.length === 1 ? lines[0] : '');
    if (hit) hash = hit.match(/[0-9a-f]{64}/i)[0].toLowerCase();
    return { file, version: ver, hash, url: REPO + encodeURIComponent(file).replace(/%20/g, '%20') };
  }

  function sha256(file) {
    return new Promise((res, rej) => {
      const h = crypto.createHash('sha256'); const s = fs.createReadStream(file);
      s.on('data', (d) => h.update(d)); s.on('end', () => res(h.digest('hex'))); s.on('error', rej);
    });
  }

  function extract(pkg, dest) {
    // El paquete oficial es un autoextraíble 7-Zip: -y (sin preguntas) -o<carpeta>.
    return new Promise((res) => {
      let done = false;
      const fin = () => { if (!done) { done = true; res(findBat(dest)); } };
      try {
        const p = spawn(pkg, ['-y', '-o' + dest], { windowsHide: true, stdio: 'ignore' });
        p.on('close', fin); p.on('error', fin);
        setTimeout(() => { try { p.kill(); } catch (e) {} fin(); }, 12 * 60 * 1000);
      } catch (e) { fin(); }
    });
  }

  async function install() {
    if (downloading) return;
    downloading = { cancel: false };
    const st = (o) => ctx.send('tron:install', o);
    try {
      fs.mkdirSync(base, { recursive: true });
      st({ step: 'check', msg: 'Consultando el repositorio oficial de Tron…' });
      const info = await latest();
      const pkg = path.join(base, info.file);
      let have = false;
      if (fs.existsSync(pkg) && info.hash) { st({ step: 'verify', msg: 'Comprobando el paquete que ya tenías…' }); have = (await sha256(pkg)) === info.hash; }
      if (!have) {
        st({ step: 'download', msg: 'Descargando ' + info.file, pct: 0 });
        const r = await fetch(info.url);
        if (!r.ok || !r.body) throw new Error('El servidor respondió ' + r.status);
        const total = Number(r.headers.get('content-length')) || 0;
        const tmp = pkg + '.part';
        const ws = fs.createWriteStream(tmp);
        const reader = r.body.getReader();
        let got = 0, last = 0, t0 = Date.now();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (downloading.cancel) { try { await reader.cancel(); } catch (e) {} ws.destroy(); try { fs.unlinkSync(tmp); } catch (e) {} throw new Error('Descarga cancelada'); }
          if (!ws.write(Buffer.from(value))) await new Promise((ok) => ws.once('drain', ok));
          got += value.length;
          if (Date.now() - last > 400) {
            last = Date.now();
            const mbps = got / 1048576 / Math.max(1, (Date.now() - t0) / 1000);
            st({ step: 'download', pct: total ? Math.round(got / total * 100) : 0, msg: 'Descargando… ' + Math.round(got / 1048576) + (total ? ' / ' + Math.round(total / 1048576) : '') + ' MB  ·  ' + mbps.toFixed(1) + ' MB/s' });
          }
        }
        await new Promise((ok) => ws.end(ok));
        st({ step: 'verify', msg: 'Verificando la integridad (SHA-256)…', pct: 100 });
        const sum = await sha256(tmp);
        if (info.hash && sum !== info.hash) { try { fs.unlinkSync(tmp); } catch (e) {} throw new Error('La verificación SHA-256 NO coincide con la oficial. Borré la descarga por seguridad.'); }
        try { fs.unlinkSync(pkg); } catch (e) {}
        fs.renameSync(tmp, pkg);
      }
      st({ step: 'extract', msg: 'Extrayendo Tron…', pct: 100 });
      const dest = path.join(base, 'app');
      try { fs.rmSync(dest, { recursive: true, force: true }); } catch (e) {}
      fs.mkdirSync(dest, { recursive: true });
      const bat = await extract(pkg, dest);
      if (!bat) throw new Error('No pude extraer el paquete automáticamente. Ábrelo a mano desde ' + base);
      fs.writeFileSync(path.join(base, 'kitsu-tron.json'), JSON.stringify({ version: info.version, file: info.file, verified: !!info.hash, sha256: info.hash, date: new Date().toISOString() }, null, 2));
      st({ step: 'done', msg: 'Tron v' + info.version + ' listo' + (info.hash ? ' (integridad verificada)' : ''), done: true });
    } catch (e) {
      st({ step: 'error', error: String(e.message || e).slice(0, 220) });
    } finally { downloading = null; ctx.send('tron:status', status()); }
  }
  function cancelInstall() { if (downloading) downloading.cancel = true; }

  function flagsFor(opts) {
    const f = ['-a'];                                   // automático (implica aceptar el aviso de Tron)
    for (const o of OPTIONS) {
      const v = !!(opts && opts[o.id]);
      if (v && o.on) f.push(o.on);
      if (!v && o.off) f.push(o.off);
    }
    return f;
  }

  const logFile = () => path.join(process.env.SystemDrive || 'C:', 'logs', 'tron', 'tron.log');
  const stateFile = () => path.join(base, 'kitsu-tron-run.json');
  const saveRun = () => { try { fs.writeFileSync(stateFile(), JSON.stringify({ pid: runState.pid, out: runState.out, t0: runState.t0, flags: runState.flags })); } catch (e) {} };
  const clearRun = () => { try { fs.unlinkSync(stateFile()); } catch (e) {} };

  // Tron cierra los programas abiertos en su etapa 0. Para que el panel siga vivo, añadimos a Kitsu
  // a las listas blancas de NUESTRA copia de Tron (es justo para lo que existen esos archivos).
  function whitelistSelf(bat) {
    const res = path.join(path.dirname(bat), 'resources', 'stage_0_prep');
    const add = (file, line) => { try { const t = fs.readFileSync(file, 'latin1'); if (!t.toLowerCase().split(/\r?\n/).includes(line.toLowerCase())) fs.appendFileSync(file, '\r\n' + line + '\r\n', 'latin1'); } catch (e) {} };
    const exe = process.execPath;
    add(path.join(res, 'processkiller', 'whitelist.txt'), path.basename(exe, '.exe').toLowerCase());
    add(path.join(res, 'rkill', 'rkill_process_whitelist.txt'), exe);
  }
  // Restos de una ejecución anterior interrumpida: Tron los usaría para "reanudar" con las opciones viejas.
  function clearResume(bat) {
    for (const f of ['tron_stage.txt', 'tron_switches.txt']) { try { fs.unlinkSync(path.join(path.dirname(bat), 'resources', f)); } catch (e) {} }
  }

  function alive(pid, cb) {
    if (!pid) return cb(false);
    execFile('tasklist', ['/fi', 'PID eq ' + pid, '/fo', 'csv', '/nh'], { windowsHide: true, timeout: 20000 }, (err, out) => cb(!err && new RegExp('"' + pid + '"').test(out || '')));
  }

  // Sigue un archivo que crece y entrega sus líneas nuevas.
  function tail(file, from, onLines) {
    let pos = from, carry = '';
    return () => {
      let size = 0;
      try { size = fs.statSync(file).size; } catch (e) { return; }
      if (size < pos) pos = 0;
      if (size === pos) return;
      try {
        const fd = fs.openSync(file, 'r');
        const buf = Buffer.alloc(Math.min(size - pos, 262144));
        fs.readSync(fd, buf, 0, buf.length, pos); fs.closeSync(fd);
        pos += buf.length;
        const lines = (carry + buf.toString('latin1')).split(/\r?\n/);
        carry = lines.pop();
        const out = lines.map((l) => l.replace(/[\x00-\x08\x0b-\x1f]/g, '').trimEnd()).filter((l) => l.trim());
        if (out.length) onLines(out);
      } catch (e) {}
    };
  }
  function parseStages(lines) {
    for (const l of lines) {
      const m = l.match(/stage_(\d)_[a-z_-]+\s+(begin|complete)/i);
      if (m) { const n = Number(m[1]); const done = /complete/i.test(m[2]); runState.stage = n; if (done) runState.done[n] = true; ctx.send('tron:stage', { n, done }); }
      if (/TRON RUN COMPLETE/i.test(l)) runState.complete = true;
    }
  }

  function startWatch(outFrom, logFrom) {
    stopWatch();
    const tOut = tail(runState.out, outFrom, (lines) => { parseStages(lines); ctx.send('tron:log', { lines: lines.map((l) => l.slice(0, 400)) }); });
    const tLog = tail(logFile(), logFrom, (lines) => parseStages(lines));     // respaldo para detectar etapas
    let n = 0;
    watch = setInterval(() => {
      tOut(); tLog();
      if (runState.complete) { tOut(); return finish(true); }
      if (++n % 6 === 0) alive(runState.pid, (up) => { if (!up && runState.running) { tOut(); tLog(); finish(!!runState.complete); } });
    }, 2000);
  }
  function stopWatch() { if (watch) { clearInterval(watch); watch = null; } }
  function finish(ok) {
    if (!runState.running) return;
    runState.running = false; stopWatch(); clearRun();
    ctx.send('tron:finished', { ok, stopped: !!runState.stopping, minutes: Math.round((Date.now() - runState.t0) / 60000), log: logFile() });
    if (ctx.notify) ctx.notify('Kitsu — Tron', ok ? 'La limpieza profunda terminó. Reinicia el PC antes de seguir.' : 'Tron se detuvo antes de terminar.');
    if (ctx.say) ctx.say(ok ? '¡Limpieza profunda terminada! Reinicia el PC 🧼✨' : 'Tron se detuvo antes de terminar.');
  }

  function run(opts) {
    const bat = findBat(base);
    if (!bat) { ctx.send('tron:finished', { ok: false, error: 'Tron no está instalado todavía.' }); return; }
    if (runState.running || runState.waiting) return;
    const flags = flagsFor(opts).concat('-np');           // -np: sin "pulse una tecla" al final
    whitelistSelf(bat); clearResume(bat);
    const out = path.join(base, 'salida-' + new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19) + '.log');
    let logSize = 0;
    try { logSize = fs.statSync(logFile()).size; } catch (e) {}
    // Oculto, sin teclado (<nul: cualquier "pausa" sigue sola) y con TODA la salida volcada a un archivo que Kitsu muestra.
    const arg = '/c ""' + bat + '" ' + flags.join(' ') + ' <nul >"' + out + '" 2>&1"';
    const cmd = "try { $p = Start-Process -FilePath cmd.exe -Verb RunAs -WindowStyle Hidden -PassThru -WorkingDirectory '" + path.dirname(bat).replace(/'/g, "''") + "' -ArgumentList '" + arg.replace(/'/g, "''") + "'; 'STARTED ' + $p.Id } catch { 'CANCELLED' }";
    runState = { waiting: true };
    ctx.send('tron:waiting', { flags, dry: flags.includes('-d') });
    execFile(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { windowsHide: true, timeout: 20 * 60 * 1000 }, (err, stdout) => {
      const m = /STARTED\s+(\d+)/.exec(stdout || '');
      if (!m) { runState = { running: false }; ctx.send('tron:finished', { ok: false, error: 'No se concedió el permiso de administrador: no se ejecutó nada.' }); return; }
      runState = { running: true, pid: Number(m[1]), out, t0: Date.now(), stage: -1, done: {}, flags };
      saveRun();
      ctx.send('tron:started', { flags, dry: flags.includes('-d'), log: logFile(), t0: runState.t0 });
      if (ctx.say) ctx.say('Tron en marcha dentro de Kitsu 🛡️ Tarda varias horas: no apagues el PC.');
      startWatch(0, logSize);
    });
  }

  // Si Kitsu se cerró (o lo cerró Tron) con una limpieza en curso, se vuelve a enganchar a ella.
  function reattach() {
    if (runState.running) { ctx.send('tron:started', { flags: runState.flags, dry: (runState.flags || []).includes('-d'), log: logFile(), t0: runState.t0, resumed: true }); for (const n of Object.keys(runState.done || {})) ctx.send('tron:stage', { n: Number(n), done: true }); if (runState.stage >= 0) ctx.send('tron:stage', { n: runState.stage, done: !!runState.done[runState.stage] }); startWatch(Math.max(0, safeSize(runState.out) - 60000), safeSize(logFile())); return; }
    let st = null;
    try { st = JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch (e) { return; }
    alive(st.pid, (up) => {
      if (!up) { clearRun(); return; }
      runState = { running: true, pid: st.pid, out: st.out, t0: st.t0 || Date.now(), stage: -1, done: {}, flags: st.flags || [] };
      ctx.send('tron:started', { flags: runState.flags, dry: runState.flags.includes('-d'), log: logFile(), t0: runState.t0, resumed: true });
      startWatch(0, 0);        // relee la salida completa para reconstruir las etapas
    });
  }
  function safeSize(f) { try { return fs.statSync(f).size; } catch (e) { return 0; } }

  // Detener: mata el árbol de procesos de Tron (requiere administrador) y borra su estado de reanudación.
  function stop() {
    if (!runState.running || !runState.pid) return;
    const pid = runState.pid; const bat = findBat(base);
    runState.stopping = true;
    const cmd = "try { Start-Process -FilePath taskkill.exe -Verb RunAs -WindowStyle Hidden -Wait -ArgumentList '/PID " + pid + " /T /F'; 'OK' } catch { 'CANCELLED' }";
    execFile(PS, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', cmd], { windowsHide: true, timeout: 20 * 60 * 1000 }, (err, stdout) => {
      if (!/OK/.test(stdout || '')) { runState.stopping = false; ctx.send('tron:log', { lines: ['[Kitsu] No se concedió el permiso: Tron sigue en marcha.'] }); return; }
      if (bat) clearResume(bat);
      ctx.send('tron:log', { lines: ['[Kitsu] Tron detenido por el usuario.'] });
      setTimeout(() => finish(false), 1500);
    });
  }
  function stopWatching() { if (runState.running) { stopWatch(); ctx.send('tron:finished', { ok: false, detached: true, log: logFile() }); } }

  return { status, install, cancelInstall, run, stop, reattach, stopWatching, flagsFor, base: () => base, logFile };
};
