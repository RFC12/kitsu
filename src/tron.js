const $ = (id) => document.getElementById(id);
const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let st = { stages: [], options: [] }, opts = {}, preset = 'safe', timer = null, t0 = 0, logPath = '', doneSet = {}, liveN = -1;

function show(v) { for (const id of ['vSetup', 'vConfig', 'vRun']) $(id).hidden = id !== v; }
function stageOff(n) {            // etapas que el perfil actual se salta por completo
  if (n === 2) return !opts.debloat;
  if (n === 3) return !opts.disinfect;
  return false;
}
function drawStages() {
  $('stages').innerHTML = st.stages.map((s) =>
    '<li class="' + (doneSet[s.n] ? 'done' : liveN === s.n ? 'live' : (stageOff(s.n) && liveN < 0 ? 'off' : '')) + '"><i></i>' +
    '<div class="n">ETAPA ' + s.n + '</div><div class="t">' + esc(s.name) + '</div><div class="w">' + esc(s.what) + '</div></li>').join('');
}
function drawOpts() {
  $('opts').innerHTML = st.options.map((o) =>
    '<label><input type="checkbox" data-o="' + o.id + '"' + (opts[o.id] ? ' checked' : '') + '><span>' + esc(o.label) + (o.hint ? '<small>' + esc(o.hint) + '</small>' : '') + '</span></label>').join('');
  window.kitsu.invoke('tron:flags', opts).then((f) => { $('flags').textContent = 'tron.bat ' + (f || []).join(' '); });
  $('bRun').textContent = opts.dry ? 'Iniciar simulación' : 'Iniciar limpieza';
  drawStages();
}
function applyPreset(p) {
  preset = p; opts = {};
  for (const o of st.options) opts[o.id] = p === 'full' ? !!o.full : !!o.safe;
  if (p === 'dry') opts.dry = true;
  document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-checked', b.dataset.preset === p ? 'true' : 'false'));
  drawOpts();
}
function setEngine() {
  const e = $('engine');
  e.textContent = st.installed ? ('motor: Tron v' + (st.version || '?') + (st.verified ? '  ✓ SHA-256 verificado' : '')) : 'motor: Tron (sin descargar)';
  e.classList.toggle('ok', !!(st.installed && st.verified));
}
function refresh(s) {
  st = s; setEngine();
  if (!Object.keys(opts).length) applyPreset('safe'); else drawStages();
  if (st.running || st.waiting) return;
  show(st.installed ? 'vConfig' : 'vSetup');
}

document.querySelector('.seg').addEventListener('click', (e) => { const b = e.target.closest('[data-preset]'); if (b) applyPreset(b.dataset.preset); });
$('opts').addEventListener('change', (e) => { const o = e.target.dataset.o; if (!o) return; opts[o] = e.target.checked; drawOpts(); });
$('agree').onchange = () => { $('bRun').disabled = !$('agree').checked; };
$('bInstall').onclick = () => { $('dlErr').hidden = true; $('dl').hidden = false; $('bInstall').disabled = true; $('bCancelDl').hidden = false; window.kitsu.send('tron:install'); };
$('bCancelDl').onclick = () => window.kitsu.send('tron:cancel-install');
$('bRun').onclick = () => { $('bRun').disabled = true; window.kitsu.send('tron:run', opts); };
$('bLog').onclick = () => window.kitsu.send('tron:open-log');
let armT = null;
$('bStop').onclick = () => {
  const b = $('bStop');
  if (!b.classList.contains('arm')) { b.classList.add('arm'); b.textContent = '¿Seguro? Pulsa otra vez para detener'; clearTimeout(armT); armT = setTimeout(() => { b.classList.remove('arm'); b.textContent = 'Detener Tron'; }, 5000); return; }
  clearTimeout(armT); b.classList.remove('arm'); b.textContent = 'Deteniendo… acepta el permiso'; b.disabled = true; window.kitsu.send('tron:stop');
};
$('bAgain').onclick = () => { doneSet = {}; liveN = -1; document.body.className = ''; $('bAgain').hidden = true; $('bStop').hidden = false; $('bStop').disabled = false; $('bStop').textContent = 'Detener Tron'; $('agree').checked = false; $('bRun').disabled = true; $('term').textContent = ''; show('vConfig'); drawStages(); };
$('bClose').onclick = () => window.kitsu.send('tron:close');

window.kitsu.on('tron:status', refresh);
window.kitsu.on('tron:install', (d) => {
  $('dl').hidden = false;
  if (d.msg) $('dlMsg').textContent = d.msg;
  if (d.pct != null) { $('dlBar').style.width = d.pct + '%'; $('dlPct').textContent = d.pct + ' %'; }
  if (d.error) { $('dlErr').hidden = false; $('dlErr').textContent = d.error; $('dl').hidden = true; }
  if (d.error || d.done) { $('bInstall').disabled = false; $('bCancelDl').hidden = true; }
});
function tick() { const s = Math.floor((Date.now() - t0) / 1000); const p = (n) => String(n).padStart(2, '0'); $('clock').textContent = p(Math.floor(s / 3600)) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60); }
window.kitsu.on('tron:waiting', (d) => {
  show('vRun'); document.body.className = 'wait'; clearInterval(timer); $('clock').textContent = '00:00:00';
  doneSet = {}; liveN = -1; drawStages(); $('term').textContent = ''; $('bStop').hidden = true; $('bAgain').hidden = true;
  $('runEyebrow').textContent = 'ESPERANDO PERMISO';
  $('runTitle').textContent = 'Acepta el permiso de administrador.';
  $('runWhat').textContent = 'Windows mostrará un aviso para permitir a Tron hacer cambios. Puede tardar un poco en aparecer si el antivirus está examinando el equipo.';
});
window.kitsu.on('tron:started', (d) => {
  show('vRun'); document.body.className = ''; logPath = d.log; doneSet = {}; liveN = -1; t0 = d.t0 || Date.now(); clearInterval(timer); timer = setInterval(tick, 1000); tick();
  $('runEyebrow').textContent = (d.dry ? 'SIMULACIÓN EN CURSO' : 'EN CURSO') + (d.resumed ? ' · REENGANCHADO' : '');
  $('runTitle').textContent = 'Tron está arrancando…';
  $('runWhat').textContent = 'Todo lo que hace Tron aparece aquí abajo. Puedes seguir usando el PC, pero no lo apagues.';
  $('runBar').style.width = '2%'; $('term').textContent = ''; $('bStop').hidden = false; $('bStop').disabled = false; $('bStop').textContent = 'Detener Tron'; $('bAgain').hidden = true; drawStages();
});
window.kitsu.on('tron:stage', (d) => {
  if (d.done) doneSet[d.n] = true; else liveN = d.n;
  const s = st.stages.find((x) => x.n === liveN);
  if (s) { $('runTitle').textContent = 'Etapa ' + s.n + ' · ' + s.name; $('runWhat').textContent = s.what; }
  $('runBar').style.width = Math.max(2, Math.round(Object.keys(doneSet).length / st.stages.length * 100)) + '%';
  drawStages();
});
window.kitsu.on('tron:log', (d) => {
  const t = $('term'); const stick = t.scrollTop + t.clientHeight >= t.scrollHeight - 30;
  t.textContent += d.lines.join('\n') + '\n';
  if (t.textContent.length > 120000) t.textContent = t.textContent.slice(-90000);
  if (stick) t.scrollTop = t.scrollHeight;
});
window.kitsu.on('tron:finished', (d) => {
  clearInterval(timer);
  if (d.error) { document.body.className = ''; show('vConfig'); $('bRun').disabled = !$('agree').checked; $('flags').textContent = d.error; return; }
  liveN = -1; drawStages();
  document.body.className = d.ok ? 'done-ok' : 'done-bad';
  $('runEyebrow').textContent = d.ok ? 'COMPLETADO' : (d.stopped ? 'DETENIDO' : 'TRON SE CERRÓ');
  $('runTitle').textContent = d.ok ? 'Limpieza terminada.' : (d.stopped ? 'Detuviste la limpieza.' : 'Tron terminó antes de completar las etapas.');
  $('runWhat').textContent = d.ok ? ('Duró ' + d.minutes + ' min. Reinicia el PC antes de seguir usándolo.') : (d.stopped ? 'Lo hecho hasta ese momento queda aplicado. Puedes volver a lanzarla cuando quieras.' : 'Mira las últimas líneas de abajo: ahí dice por qué se cerró.');
  if (d.ok) $('runBar').style.width = '100%';
  $('bAgain').hidden = false; $('bStop').hidden = true;
});
window.kitsu.invoke('tron:status').then((s) => { refresh(s); window.kitsu.send('tron:reattach'); });
