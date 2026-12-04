const $ = (id) => document.getElementById(id);
const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const jobs = new Map();

function lang() { const v = $('lang').value; return v === '__other' ? ($('langOther').value.trim() || 'Inglés') : v; }
function saveLang() { try { localStorage.setItem('kitsu.tl.lang', $('lang').value); localStorage.setItem('kitsu.tl.other', $('langOther').value); } catch (e) {} }

function draw(j) {
  let el = document.querySelector('.job[data-id="' + j.id + '"]');
  if (!el) {
    const hint = $('dropHint'); if (hint) hint.style.display = jobs.size ? 'none' : '';
    el = document.createElement('div'); el.dataset.id = j.id; $('jobs').prepend(el);
  }
  el.className = 'job ' + j.state;
  const live = j.state === 'running' || j.state === 'queued';
  el.innerHTML =
    '<div class="n">' + esc(j.name || 'Imagen') + (j.lang ? ' → ' + esc(j.lang) : '') + '</div>' +
    '<div class="m">' + esc(j.msg || '') + '</div>' +
    (live ? '<div class="bar"><i style="width:' + (j.pct || (j.state === 'running' ? 4 : 0)) + '%"></i></div>' : '') +
    '<div class="acts">' +
      (live ? '<button class="ghost mini" data-act="cancel">Cancelar</button>' : '') +
      (j.state === 'done' ? '<button class="primary mini" data-act="open">Abrir</button><button class="ghost mini" data-act="folder">Ver en carpeta</button>' : '') +
      (j.state === 'done' && j.image ? '<button class="ghost mini" data-act="copyimg">Copiar imagen</button>' : '') +
    '</div>' +
    (j.image ? '<img alt="Imagen traducida" src="' + j.image + '" data-act="open">' : '');
}

window.kitsu.on('tl:job', (d) => {
  const j = Object.assign(jobs.get(d.id) || {}, d);
  jobs.set(d.id, j);
  if ($('dropHint')) $('dropHint').style.display = 'none';
  draw(j);
  const live = [...jobs.values()].filter((x) => x.state === 'running' || x.state === 'queued').length;
  $('status').textContent = live ? ('Traduciendo · ' + live + ' pendiente' + (live > 1 ? 's' : '')) : 'IA local · sin límites';
});
$('jobs').addEventListener('click', (e) => {
  const a = e.target.closest('[data-act]'); const el = e.target.closest('.job'); if (!a || !el) return;
  const j = jobs.get(Number(el.dataset.id)); if (!j) return;
  if (a.dataset.act === 'cancel') window.kitsu.send('tl:cancel', j.id);
  if (a.dataset.act === 'open') window.kitsu.send('tl:open', j.out);
  if (a.dataset.act === 'folder') window.kitsu.send('tl:reveal', j.out);
  if (a.dataset.act === 'copyimg') window.kitsu.send('tl:copy-image', j.out);
});

$('bFiles').onclick = () => window.kitsu.send('tl:pick', lang());
$('bShot').onclick = () => window.kitsu.send('tl:screenshot', lang());
$('bClip').onclick = () => window.kitsu.send('tl:clipboard', lang());
$('bClose').onclick = () => window.kitsu.send('tl:close');
$('bText').onclick = () => { const t = $('src').value.trim(); if (t) window.kitsu.send('tl:text', { text: t, lang: lang() }); };
$('bCopy').onclick = () => { if ($('dst').value) window.kitsu.send('tl:copy', $('dst').value); };
$('src').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.ctrlKey) $('bText').click(); });
window.kitsu.on('tl:text', (d) => {
  $('bText').disabled = !!d.busy;
  if (d.out != null) $('dst').value = d.out;
  $('tStatus').textContent = d.error ? d.error : (d.busy ? 'Traduciendo…' : '');
});
window.kitsu.on('tl:note', (d) => { $('status').textContent = d; });

let depth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); depth++; document.body.classList.add('drag'); if ($('dropHint')) $('dropHint').style.display = ''; });
window.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('dragleave', (e) => { e.preventDefault(); if (--depth <= 0) { depth = 0; document.body.classList.remove('drag'); if ($('dropHint') && jobs.size) $('dropHint').style.display = 'none'; } });
window.addEventListener('drop', (e) => {
  e.preventDefault(); depth = 0; document.body.classList.remove('drag');
  const paths = [...(e.dataTransfer.files || [])].map((f) => window.kitsu.pathFor(f)).filter(Boolean);
  if (paths.length) window.kitsu.send('tl:add', { files: paths, lang: lang() });
});
window.addEventListener('paste', (e) => {
  if (document.activeElement === $('src')) return;
  if ([...(e.clipboardData.items || [])].some((i) => i.type.startsWith('image/'))) { e.preventDefault(); window.kitsu.send('tl:clipboard', lang()); }
});

window.kitsu.invoke('tl:langs').then((l) => {
  $('lang').innerHTML = (l || []).map((x) => '<option>' + esc(x) + '</option>').join('') + '<option value="__other">Otro idioma…</option>';
  try { const s = localStorage.getItem('kitsu.tl.lang'); if (s) $('lang').value = s; $('langOther').value = localStorage.getItem('kitsu.tl.other') || ''; } catch (e) {}
  $('langOther').hidden = $('lang').value !== '__other';
});
$('lang').onchange = () => { $('langOther').hidden = $('lang').value !== '__other'; if (!$('langOther').hidden) $('langOther').focus(); saveLang(); };
$('langOther').onchange = saveLang;
