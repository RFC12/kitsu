// Lanzador de Kitsu: muestra el menú de Kitsu como un panel visual con búsqueda.
'use strict';
const K = window.kitsu;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const EMO = /^((?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|️|‍|⏻)+)\s*/u;
const EMO_END = /\s*((?:\p{Extended_Pictographic}|️|‍)+)\s*$/u;

let M = null, cat = localStorage.getItem('ln:cat') || '', sel = -1, flat = [];

// Tema compartido con el modo Proyecto
function applyTheme() {
  try {
    const t = JSON.parse(localStorage.getItem('kitsu:theme')) || {}; const r = document.documentElement;
    r.dataset.theme = t.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : (t.theme || 'dark');
    r.dataset.accent = t.accent || 'fox';
    const m = /^#?([0-9a-f]{6})$/i.exec(t.custom || '');
    if (m) { const n = parseInt(m[1], 16), rgb = [n >> 16 & 255, n >> 8 & 255, n & 255]; r.style.setProperty('--fox', t.custom); r.style.setProperty('--fox2', `rgb(${rgb.map((v) => Math.round(v + (255 - v) * 0.35))})`); r.style.setProperty('--glow', `rgba(${rgb},.18)`); }
    else ['--fox', '--fox2', '--glow'].forEach((v) => r.style.removeProperty(v));
    const av = document.querySelector('.av span'); if (av) av.textContent = t.avatar || '🦊';
    if (t.motion === 'off') r.style.setProperty('--motion', '0'); 
  } catch (e) {}
}
applyTheme();

function parse(label) {
  let l = String(label || '').trim(), icon = '', sub = '';
  let m = EMO.exec(l); if (m) { icon = m[1]; l = l.slice(m[0].length); }
  m = EMO_END.exec(l); if (m && !icon) { icon = m[1]; l = l.slice(0, m.index); } else if (m) l = l.slice(0, m.index);
  m = /\s*[(—–-]\s*([^()]+?)\)?\s*$/.exec(l);
  if (m && /\(/.test(l)) { sub = m[1].replace(/\)$/, ''); l = l.slice(0, l.lastIndexOf('(')).trim(); }
  else { const d = l.split(/\s+—\s+/); if (d.length > 1) { l = d[0]; sub = d.slice(1).join(' — '); } }
  return { icon, title: l.replace(/…$/, '…'), sub };
}

const HERO = /chat de kitsu/i;
function render() {
  if (!M) return;
  const top = M.items.filter((i) => !i.sep && !i.submenu && !/^salir$/i.test(i.label));
  $('#tiles').innerHTML = top.map((it, n) => {
    const p = parse(it.label);
    return `<button class="tile ${HERO.test(it.label) ? 'hero' : ''}" data-id="${it.id}" style="animation-delay:${n * 25}ms"><span class="ic">${esc(p.icon || '✨')}</span><span><b>${esc(p.title)}</b>${p.sub ? `<br><small>${esc(p.sub)}</small>` : ''}</span></button>`;
  }).join('');
  const cats = M.items.filter((i) => i.submenu);
  if (!cats.some((c) => c.id === cat)) cat = cats[0] ? cats[0].id : '';
  $('#catnav').innerHTML = cats.map((c) => { const p = parse(c.label); return `<button class="cat ${c.id === cat ? 'on' : ''}" data-cat="${c.id}">${esc(p.icon)} ${esc(p.title)}</button>`; }).join('');
  const c = cats.find((x) => x.id === cat);
  $('#panel').innerHTML = c ? rowsHtml(c.submenu) : '';
  $('#panel').style.animation = 'none'; void $('#panel').offsetWidth; $('#panel').style.animation = '';
  const quit = M.items.find((i) => /^salir$/i.test(i.label)); $('#quit').dataset.id = quit ? quit.id : '';
  $('#ver').textContent = 'Kitsu v' + M.version;
  $('#modelPill').textContent = M.model ? '🧠 ' + M.model : '';
  $('#gamePill').hidden = !M.gaming;
}
function rowsHtml(items) {
  let out = '', radios = [];
  const flushR = () => { if (radios.length) { out += `<div class="radios">${radios.map((r) => `<div class="rad ${r.checked ? 'on' : ''}" data-id="${r.id}" data-keep="1"><i></i>${esc(parse(r.label).title)}${parse(r.label).sub ? ` <span style="color:var(--dim)">— ${esc(parse(r.label).sub)}</span>` : ''}</div>`).join('')}</div>`; radios = []; } };
  for (const it of items) {
    if (it.type === 'radio') { radios.push(it); continue; }
    flushR();
    if (it.sep) continue;
    const p = parse(it.label);
    if (it.submenu) {
      out += `<div class="grp">${esc(p.icon)} ${esc(p.title)}</div>`;
      const onlyRadios = it.submenu.filter((x) => !x.sep).every((x) => x.type === 'radio');
      if (onlyRadios) { radios = it.submenu.filter((x) => !x.sep); flushR(); } else out += rowsHtml(it.submenu);
      continue;
    }
    if (!it.enabled) { out += `<div class="row dis"><span class="ri">${esc(p.icon || 'ⓘ')}</span><span class="rt">${esc(p.title)}${p.sub ? ' — ' + esc(p.sub) : ''}</span></div>`; continue; }
    if (it.type === 'checkbox') { out += `<div class="row" data-id="${it.id}" data-keep="1"><span class="ri">${esc(p.icon || '⚙️')}</span><span class="rt">${esc(p.title)}${p.sub ? `<small>${esc(p.sub)}</small>` : ''}</span><span class="sw ${it.checked ? 'on' : ''}"></span></div>`; continue; }
    out += `<div class="row" data-id="${it.id}"><span class="ri">${esc(p.icon || '›')}</span><span class="rt">${esc(p.title)}${p.sub ? `<small>${esc(p.sub)}</small>` : ''}</span><span class="go">→</span></div>`;
  }
  flushR();
  return out || '<div class="empty">Sin opciones</div>';
}

// ---- Búsqueda en TODAS las opciones (incluidos submenús) ----
function flatten(items, trail) {
  const out = [];
  for (const it of items) {
    if (it.sep) continue;
    const p = parse(it.label);
    if (it.submenu) out.push(...flatten(it.submenu, trail.concat(p.title)));
    else if (it.enabled) out.push({ ...it, p, path: trail.join(' › ') });
  }
  return out;
}
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
function search(q) {
  const res = $('#results');
  if (!q) { res.hidden = true; $('#body').hidden = false; sel = -1; return; }
  $('#body').hidden = true; res.hidden = false;
  const words = norm(q).split(/\s+/).filter(Boolean);
  flat = flatten(M.items, []).map((it) => { const hay = norm(it.p.title + ' ' + it.p.sub + ' ' + it.path); const score = words.every((w) => hay.includes(w)) ? (norm(it.p.title).startsWith(words[0]) ? 2 : 1) : 0; return { it, score }; }).filter((x) => x.score).sort((a, b) => b.score - a.score).map((x) => x.it);
  sel = flat.length ? 0 : -1;
  const hl = (t) => { let h = esc(t); for (const w of words) h = h.replace(new RegExp('(' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ')', 'ig'), '<mark>$1</mark>'); return h; };
  res.innerHTML = flat.map((it, i) => `<div class="row ${i === sel ? 'sel' : ''}" data-id="${it.id}" ${it.type === 'checkbox' || it.type === 'radio' ? 'data-keep="1"' : ''}><span class="ri">${esc(it.p.icon || '›')}</span><span class="rt">${hl(it.p.title)}${it.path ? `<small class="path">${esc(it.path)}</small>` : ''}</span>${it.type === 'checkbox' ? `<span class="sw ${it.checked ? 'on' : ''}"></span>` : it.type === 'radio' ? (it.checked ? '<span class="go">●</span>' : '<span class="go">○</span>') : '<span class="go">↵</span>'}</div>`).join('') || `<div class="empty">Nada coincide con «${esc(q)}»</div>`;
}

// ---- Acciones ----
function run(el) {
  const id = el.dataset.id; if (!id) return;
  const keep = !!el.dataset.keep;
  if (keep) { const s = el.querySelector('.sw'); if (s) s.classList.toggle('on'); if (el.classList.contains('rad')) { el.parentElement.querySelectorAll('.rad').forEach((r) => r.classList.toggle('on', r === el)); } }
  K.send('ln:run', { id, keep });
  if (!keep) $('#q').value = '';
}
document.addEventListener('click', (e) => {
  const c = e.target.closest('[data-cat]'); if (c) { cat = c.dataset.cat; localStorage.setItem('ln:cat', cat); render(); return; }
  const t = e.target.closest('[data-id]'); if (t && !t.classList.contains('dis')) run(t);
});
document.addEventListener('mousemove', (e) => { const t = e.target.closest('.tile'); if (t) { const r = t.getBoundingClientRect(); t.style.setProperty('--mx', (e.clientX - r.left) + 'px'); t.style.setProperty('--my', (e.clientY - r.top) + 'px'); } });
$('#q').addEventListener('input', () => search($('#q').value.trim()));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if ($('#q').value) { $('#q').value = ''; search(''); } else K.send('ln:hide'); return; }
  if (!$('#results').hidden && flat.length) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + flat.length) % flat.length; document.querySelectorAll('#results .row').forEach((r, i) => r.classList.toggle('sel', i === sel)); const s = document.querySelectorAll('#results .row')[sel]; if (s) s.scrollIntoView({ block: 'nearest' }); }
    if (e.key === 'Enter') { const s = document.querySelectorAll('#results .row')[sel]; if (s) run(s); }
    return;
  }
  if (e.key.length === 1 && !e.ctrlKey && !e.altKey && document.activeElement !== $('#q')) $('#q').focus();
});
$('#close').addEventListener('click', () => K.send('ln:hide'));
$('#classic').addEventListener('click', () => K.send('ln:classic'));
$('#quit').addEventListener('click', (e) => { if (e.currentTarget.dataset.id) K.send('ln:run', { id: e.currentTarget.dataset.id }); });

async function status() {
  try { const s = await K.invoke('ln:status'); $('#olDot').className = 'dot ' + (s.ollama ? 'on' : 'off'); $('#olTxt').textContent = s.ollama ? 'IA lista' : 'IA apagada'; $('#ramPill').textContent = 'RAM ' + s.ram + '%'; } catch (e) {}
}
K.on('ln:model', (m) => {
  const fresh = !M || document.hidden !== false;
  M = m; render();
  if (!$('#q').value) search('');
  const sh = $('#shell'); sh.classList.remove('in'); void sh.offsetWidth; sh.classList.add('in');
  applyTheme();
  status(); setTimeout(() => $('#q').focus(), 30);
  void fresh;
});
K.invoke('ln:model').then((m) => { if (!M) { M = m; render(); status(); $('#shell').classList.add('in'); $('#q').focus(); } }).catch(() => {});
