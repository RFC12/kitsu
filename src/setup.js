'use strict';
const K = window.kitsu;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GB = 1024 ** 3;
const fmt = (b) => (!b ? '0' : b >= GB ? (b / GB).toFixed(b >= 100 * GB ? 0 : 1) + ' GB' : Math.round(b / 1024 ** 2) + ' MB');
async function call(method, args) { const r = await K.invoke('su:call', { method, args }); if (!r || !r.ok) throw new Error((r && r.error) || 'Error'); return r.data; }
function toast(t, bad) { const e = $('#toast'); e.textContent = t; e.className = 'toast' + (bad ? ' bad' : ''); e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (e.hidden = true), 4500); }
let R = null; const busy = new Set();

function render(r) {
  R = r;
  const h = r.hw;
  const missing = r.components.filter((c) => !c.ok && !c.optional);
  const reqMissing = r.components.filter((c) => c.required && !c.ok);
  const hero = $('#hero');
  hero.className = 'hero ' + (reqMissing.length ? 'warn' : missing.length ? 'warn' : 'ok');
  $('#heroIcon').textContent = reqMissing.length ? '🧩' : missing.length ? '✨' : '✅';
  $('#heroTitle').textContent = reqMissing.length ? `Faltan ${reqMissing.length} componente${reqMissing.length > 1 ? 's' : ''} esencial${reqMissing.length > 1 ? 'es' : ''} para la IA` : missing.length ? 'Kitsu está listo · hay extras recomendados' : '¡Todo listo! Kitsu tiene todo lo que necesita';
  $('#heroSub').textContent = r.kitsu.firstRun ? 'Primera vez en este equipo: revisé tu hardware y te digo qué falta.' : r.kitsu.previous && r.kitsu.previous !== r.kitsu.version ? `Actualizado de ${r.kitsu.previous} a ${r.kitsu.version}. Revisé que todo siga en orden.` : 'Revisión de componentes y almacenamiento de este equipo.';
  $('#fixAll').hidden = !missing.some((c) => c.action); $('#recheck').hidden = false;
  $('#kitsuInfo').innerHTML = `<div>Versión <b>${esc(r.kitsu.version)}</b> ${r.kitsu.portable ? '· portable' : r.kitsu.packaged ? '· instalada' : '· desarrollo'}</div><div>Carpeta <b title="${esc(r.kitsu.installDir)}">${esc(r.kitsu.installDir.length > 34 ? '…' + r.kitsu.installDir.slice(-33) : r.kitsu.installDir)}</b></div><div>Sistema <b>${esc(r.disks.os || '')}</b></div>`;

  const g = (h.gpus || []).filter((x) => x.name && !/basic|virtual|parsec/i.test(x.name));
  const ramPct = Math.round((1 - h.ram.free / h.ram.total) * 100);
  $('#hw').innerHTML = `<div class="row"><span class="k">CPU</span><span><b>${esc(h.cpu.name)}</b><br><span class="d">${h.cpu.cores || '?'} núcleos · ${h.cpu.threads} hilos</span></span></div>
    <div class="row"><span class="k">RAM</span><span><b>${fmt(h.ram.total)}</b> · ${fmt(h.ram.free)} libres<div class="bar2 ${ramPct > 85 ? 'hi' : ''}"><i style="width:${ramPct}%"></i></div></span></div>
    ${g.map((x) => { const used = x.vramUsed != null && x.vramTotal ? Math.round(x.vramUsed / x.vramTotal * 100) : 0; return `<div class="row"><span class="k">GPU</span><span><b>${esc(x.name)}</b><br>VRAM dedicada <b>${fmt(x.vramTotal)}</b>${x.vramFree != null && x.measured && x.vramUsed != null ? ` · ${fmt(x.vramFree)} libres` : ''}${used ? `<div class="bar2 vio"><i style="width:${used}%"></i></div>` : ''}<span class="d"> · compartida hasta ${fmt(x.sharedMax)} (RAM, más lenta)</span></span></div>`; }).join('') || '<div class="row"><span class="k">GPU</span><span>Sin GPU dedicada: la IA usará la CPU.</span></div>'}`;
  $('#reqs').innerHTML = r.requirements.map((q) => `<div class="req"><span class="${q.ok ? (q.warn ? 'warnc' : 'okc') : 'badc'}">${q.ok ? (q.warn ? '●' : '✔') : '✖'}</span><span>${esc(q.name)}</span><span class="d">${esc(q.detail)}</span></div>`).join('');

  const modelsDrive = (r.components.find((c) => c.id === 'models-drive') || {}).detail || '';
  const instDrive = (r.kitsu.installDir.match(/^[A-Za-z]:/) || [''])[0].toUpperCase();
  const disks = r.disks.disks.length ? r.disks.disks : [{ model: 'Unidades', drives: r.disks.drives.map((d) => d.letter) }];
  $('#drives').innerHTML = disks.map((d) => `<div class="disk"><div class="dh"><span>💽</span><span class="m">${esc(d.model)}</span>${d.kind ? `<span class="tag">${esc(d.kind)}</span>` : ''}${d.size ? `<span class="tag">${fmt(d.size)}</span>` : ''}${d.status && d.status !== 'OK' ? `<span class="tag badc">${esc(d.status)}</span>` : ''}</div>
    ${r.disks.drives.filter((v) => (d.drives || []).includes(v.letter)).map((v) => { const pct = v.size ? Math.round((1 - v.free / v.size) * 100) : 0; return `<div class="vol"><div class="vh"><b>${esc(v.letter)} ${esc(v.label || '')}${v.letter.toUpperCase() === instDrive ? '<span class="mark">Kitsu</span>' : ''}${modelsDrive.includes(v.letter) ? '<span class="mark">modelos IA</span>' : ''}</b><span>${fmt(v.free)} libres de ${fmt(v.size)} · ${esc(v.fs || '')}</span></div><div class="bar2 ${pct > 90 ? 'hi' : ''}"><i style="width:${pct}%"></i></div></div>`; }).join('') || '<div class="vol"><span class="d">Sin volúmenes visibles</span></div>'}</div>`).join('');

  const groups = [...new Set(r.components.map((c) => c.group))];
  $('#comps').innerHTML = groups.map((gname) => `<div class="grp"><h4>${esc(gname)}</h4>${r.components.filter((c) => c.group === gname).map(compHtml).join('')}</div>`).join('');
}
function compHtml(c) {
  const running = busy.has(c.id);
  const cls = running ? 'run' : c.ok ? 'ok' : c.optional || !c.required ? 'opt' : 'no';
  const icon = running ? '⏳' : c.ok ? '✔' : c.required ? '✖' : '＋';
  const label = { install: 'Instalar', start: 'Encender', pull: c.recommended ? 'Descargar ' + c.recommended.name : 'Descargar', whisper: 'Instalar motor', 'move-models': 'Mover modelos' }[c.action] || '';
  return `<div class="comp ${cls}" id="c-${c.id}"><span class="st">${icon}</span><div><div class="n">${esc(c.name)}${c.size && c.action ? `<small>≈ ${fmt(c.size)}</small>` : ''}${c.required ? '<small>esencial</small>' : ''}</div><div class="d">${esc(c.detail)}</div>${c.suggestion ? `<div class="s">${esc(c.suggestion)}</div>` : ''}<div class="prog" hidden><i></i></div></div>
    <div>${c.action && !c.ok || c.action === 'pull' || c.action === 'move-models' ? `<button class="${c.required ? 'primary' : 'ghost'} sm" data-act="${c.id}" ${running ? 'disabled' : ''}>${running ? 'En curso…' : esc(label)}</button>` : ''}</div></div>`;
}
async function doInstall(id) {
  const c = R.components.find((x) => x.id === id); if (!c || busy.has(id)) return;
  if (c.needs && !R.components.find((x) => x.id === c.needs).ok) { toast('Primero instala ' + R.components.find((x) => x.id === c.needs).name, true); return; }
  busy.add(id); render(R);
  try {
    const act = c.action === 'start' ? 'start' : c.action === 'pull' ? 'model' : c.action === 'move-models' ? 'move-models' : c.action === 'whisper' ? 'whisper' : id;
    const ok = await call('install', { id: act, name: c.recommended && c.recommended.name, target: c.target });
    toast(ok ? c.name + ': listo ✔' : c.name + ': no se completó', !ok);
  } catch (e) { toast(e.message, true); }
  busy.delete(id);
  await recheck();
}
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) doInstall(b.dataset.act); });
$('#fixAll').addEventListener('click', async () => {
  const order = ['ollama', 'model', 'models-drive', 'dotnet', 'python', 'whisper', 'git', 'gh', 'node'];
  $('#fixAll').disabled = true;
  for (const id of order) { const c = R.components.find((x) => x.id === id); if (c && !c.ok && c.action && !c.optional) await doInstall(id); }
  $('#fixAll').disabled = false;
});
// ---- Detección dinámica: mientras el asistente está abierto, revisa en silencio cada pocos segundos ----
const sig = (r) => r.components.map((c) => c.id + ':' + (c.ok ? 1 : 0) + (c.running ? 'r' : '')).join(',');
let polling = false;
async function quickCheck() {
  if (polling || !R || busy.size || document.hidden) return;
  polling = true;
  try {
    const r = await call('check', { quick: true });
    const before = new Map(R.components.map((c) => [c.id, c.ok]));
    if (sig(r) !== sig(R)) {
      const nuevos = r.components.filter((c) => c.ok && before.get(c.id) === false).map((c) => c.name);
      render(r);
      if (nuevos.length) { toast('✔ Detectado: ' + nuevos.join(', ')); nuevos.forEach((n) => { const c = r.components.find((x) => x.name === n); const el = c && document.getElementById('c-' + c.id); if (el) { el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1600); } }); }
    }
  } catch (e) {}
  polling = false;
}
setInterval(quickCheck, 5000);
window.addEventListener('focus', quickCheck);
document.addEventListener('visibilitychange', quickCheck);

async function recheck() { $('#hero').className = 'hero'; $('#heroIcon').textContent = '🔎'; $('#heroTitle').textContent = 'Revisando tu equipo…'; try { render(await call('check')); } catch (e) { toast(e.message, true); } }
$('#recheck').addEventListener('click', recheck);
K.on('su:event', (ev) => {
  if (ev.type === 'progress') $('#heroSub').textContent = ev.text;
  if (ev.type === 'pull') { const row = document.getElementById('c-model'); if (row) { const p = row.querySelector('.prog'); p.hidden = false; p.firstElementChild.style.width = (ev.total ? Math.round(ev.completed / ev.total * 100) : 3) + '%'; row.querySelector('.d').textContent = (ev.status || '') + (ev.total ? ` · ${fmt(ev.completed)} de ${fmt(ev.total)}` : ''); } }
  if (ev.type === 'install' && ev.state === 'error') toast(ev.text || 'Error', true);
});
document.querySelectorAll('.wb button').forEach((b) => b.addEventListener('click', () => K.send(b.dataset.w === 'min' ? 'su:minimize' : 'su:close')));
$('#later').addEventListener('click', () => { if ($('#dontShow').checked) call('markSeen'); K.send('su:close'); });
$('#done').addEventListener('click', async () => { await call('markSeen'); K.send('su:close'); });
recheck();
