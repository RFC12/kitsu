const $ = (id) => document.getElementById(id);
const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let fixes = [], running = '', pending = null;

function setStatus(t) { $('status').textContent = t; }
function render() {
  $('fixes').innerHTML = fixes.map((f) =>
    '<div class="fix' + (running === f.id ? ' run' : '') + '" data-id="' + f.id + '">' +
      '<div class="ic">' + f.icon + '</div>' +
      '<div class="t">' + esc(f.title) + (f.admin ? '<span class="tag">admin</span>' : '') + (f.long ? '<span class="tag">largo</span>' : '') + '</div>' +
      '<div class="d">' + esc(f.desc) + '</div>' +
      '<button class="' + (running === f.id ? 'ghost' : 'primary') + ' mini" data-run="' + f.id + '"' + (running ? ' disabled' : '') + '>' +
        (running === f.id ? '<span class="spin"></span>Reparando' : 'Reparar') + '</button>' +
    '</div>').join('');
}
function ask(f) {
  if (!f.warn) { go(f.id); return; }
  pending = f.id; $('cT').textContent = f.title; $('cM').textContent = f.warn; $('confirm').classList.add('show'); $('cYes').focus();
}
function go(id) { if (running) return; window.kitsu.send('rp:run', id); }
function logHead(t) { const l = $('log'); const h = l.querySelector('.hint'); if (h) h.remove(); const d = document.createElement('div'); d.className = 'h'; d.textContent = t; l.appendChild(d); l.scrollTop = l.scrollHeight; }
function logLine(cls, t) { const l = $('log'); const d = document.createElement('div'); d.className = 'l ' + cls; d.textContent = t; l.appendChild(d); l.scrollTop = l.scrollHeight; }

$('fixes').addEventListener('click', (e) => { const b = e.target.closest('[data-run]'); if (!b || b.disabled) return; const f = fixes.find((x) => x.id === b.dataset.run); if (f) ask(f); });
$('issues').addEventListener('click', (e) => { const b = e.target.closest('[data-run]'); if (!b) return; const f = fixes.find((x) => x.id === b.dataset.run); if (f) ask(f); });
$('cNo').onclick = () => { $('confirm').classList.remove('show'); pending = null; };
$('cYes').onclick = () => { $('confirm').classList.remove('show'); if (pending) go(pending); pending = null; };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('cNo').click(); });
$('bDiag').onclick = () => window.kitsu.send('rp:diagnose');
$('bTron').onclick = () => window.kitsu.send('rp:open-tron');
$('bClose').onclick = () => window.kitsu.send('rp:close');

window.kitsu.on('rp:running', (d) => { running = d.id; render(); setStatus('Reparando…'); logHead(d.title + (d.long ? ' (tarda varios minutos)' : '')); });
window.kitsu.on('rp:result', (d) => {
  running = ''; render();
  if (d.error) { logLine('er', d.error); setStatus('No se completó'); }
  (d.lines || []).forEach((l) => logLine(l.startsWith('OK') ? 'ok' : l.startsWith('!!') ? 'wa' : 'in', l.replace(/^(OK|··|!!)\s+/, '')));
  if (!d.error) { if (!(d.lines || []).length) logLine('in', 'Terminado.'); setStatus(d.warns ? 'Hecho, con avisos' : 'Arreglo aplicado'); }
});
window.kitsu.on('rp:diag', (d) => {
  const box = $('issues'); box.hidden = false;
  $('bDiag').disabled = !!d.running;
  if (d.running) { box.innerHTML = '<div class="is"><span><span class="spin"></span>Revisando tu equipo…</span></div>'; setStatus('Revisando…'); return; }
  setStatus('Revisión terminada');
  if (d.error) { box.innerHTML = '<div class="is"><span>No pude completar la revisión: ' + esc(d.error) + '</span></div>'; return; }
  if (!d.issues.length) { box.innerHTML = '<div class="is good"><span>✓ No encontré problemas ahora mismo.</span></div>'; return; }
  box.innerHTML = d.issues.map((i) => '<div class="is"><span>' + esc(i.msg) + '</span>' + (i.fix ? '<button class="primary mini" data-run="' + i.fix + '">Reparar</button>' : '') + '</div>').join('');
});
window.kitsu.on('rp:preselect', (id) => { const f = fixes.find((x) => x.id === id); if (f) ask(f); });
window.kitsu.invoke('rp:list').then((l) => { fixes = l || []; render(); window.kitsu.send('rp:ready'); });
