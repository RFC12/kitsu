// Gestor de almacenamiento (interfaz)
'use strict';
const K = window.kitsu;
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = (b) => (b >= 1024 ** 4 ? (b / 1024 ** 4).toFixed(2) + ' TB' : b >= 1024 ** 3 ? (b / 1024 ** 3).toFixed(1) + ' GB' : b >= 1024 ** 2 ? (b / 1024 ** 2).toFixed(0) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : b + ' B');
const base = (f) => String(f).split(/[\\/]/).pop();
const S = { drives: [], sel: '', scan: null, at: '', dups: [], junk: [] };
let RB = null;   // contenido de la Papelera

try { const t = JSON.parse(localStorage.getItem('kitsu:theme')) || {}; document.documentElement.dataset.theme = t.theme === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : (t.theme || 'dark'); document.documentElement.dataset.accent = t.accent || 'fox'; if (t.custom) { document.documentElement.style.setProperty('--fox', t.custom); } } catch (e) {}

let toastT = 0;
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3800); }
function ask(title, detail, yes = 'Sí') { return new Promise((res) => { $('#mT').textContent = title; $('#mD').textContent = detail; $('#mYes').textContent = yes; $('#modal').hidden = false; const done = (v) => { $('#modal').hidden = true; $('#mYes').onclick = $('#mNo').onclick = null; res(v); }; $('#mYes').onclick = () => done(true); $('#mNo').onclick = () => done(false); }); }
const inv = (ch, d) => K.invoke('st:' + ch, d);

// ---------- Navegación ----------
function tab(t) { document.querySelectorAll('#nav [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === t)); document.querySelectorAll('.pane').forEach((p) => p.classList.toggle('on', p.id === 'p-' + t)); if (t === 'basura' && !S.junk.length) loadJunk(); if (t === 'procesos') loadProcs(); if (t === 'papelera') loadRecycle(); if (t === 'memoria') loadMem(); if (t === 'auto') loadAuto(); if (t === 'pesados') renderBig(); }
$('#nav').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) tab(b.dataset.tab); });
document.querySelectorAll('.wb').forEach((b) => b.addEventListener('click', () => K.send('st:win', b.dataset.w)));
K.on('st:tab', (t) => tab(t));

// ---------- Unidades ----------
async function loadDrives() {
  S.drives = await inv('drives');
  if (!S.sel && S.drives[0]) S.sel = S.drives[0].letter;
  $('#drives').innerHTML = S.drives.map((d) => { const used = d.size - d.free, pct = Math.round(used / d.size * 100); return `<div class="drive ${d.letter === S.sel ? 'sel' : ''}" data-drive="${esc(d.letter)}">
    <div class="dh"><span class="dl">${esc(d.letter.replace(':', ''))}</span><div><b>${esc(d.label || 'Disco local')}</b><small>${fmt(d.size)} en total</small></div></div>
    <div class="bar ${pct >= 95 ? 'bad' : pct >= 85 ? 'warn' : ''}"><i style="width:${pct}%"></i></div>
    <div class="nums"><span><b>${fmt(d.free)}</b> libres</span><span>${pct} % usado</span></div>
    <div class="row"><button class="primary sm" data-scan="${esc(d.letter)}\\">🔎 Analizar</button><button class="ghost sm" data-scanfolder="1">📁 Una carpeta…</button></div>
    ${RB && RB.byDrive[d.letter.toUpperCase()] ? `<div class="rbline"><span>🗑 Papelera: <b>${fmt(RB.byDrive[d.letter.toUpperCase()])}</b> sin liberar</span><button data-rbempty="${esc(d.letter)}">Vaciar</button><button data-gotab="papelera">Ver</button></div>` : ''}</div>`; }).join('');
}
document.addEventListener('click', async (e) => {
  const sc = e.target.closest('[data-scan]'); if (sc) { S.sel = sc.dataset.scan.slice(0, 2); loadDrives(); return runScan(sc.dataset.scan); }
  if (e.target.closest('[data-scanfolder]')) { const f = await inv('pickFolder'); if (f) runScan(f); return; }
  const dv = e.target.closest('[data-drive]'); if (dv && !e.target.closest('button')) { S.sel = dv.dataset.drive; loadDrives(); }
});

// ---------- Escaneo ----------
async function runScan(root) {
  S.root = root; S.cur = root; S.dups = [];
  $('#treeBox').className = ''; $('#treeBox').innerHTML = `<div class="muted">Analizando ${esc(root)}… puedes seguir usando el PC.</div><div class="prog"><i></i></div><div class="muted" id="scanLive"></div>`;
  $('#scanState').textContent = 'Analizando ' + root + '…';
  try {
    S.scan = await inv('scan', { root });
    $('#scanState').innerHTML = `✔ ${esc(root)}<br>${S.scan.files.toLocaleString('es')} archivos · ${fmt(S.scan.total)} · ${(S.scan.ms / 1000).toFixed(0)} s`;
    renderTree(); renderBig(); $('#dupBox').className = 'empty'; $('#dupBox').innerHTML = `Listo para buscar duplicados en <b>${esc(root)}</b>: pulsa «Buscar duplicados».`;
  } catch (e) { $('#treeBox').innerHTML = `<div class="empty">${esc(e.message)}</div>`; $('#scanState').textContent = e.message; }
}
K.on('st:progress', (p) => { const el = $('#scanLive'); if (el) el.textContent = `${p.files.toLocaleString('es')} archivos · ${fmt(p.total)} · …${p.dir}`; });

function renderTree() {
  const sc = S.scan; if (!sc) return;
  const cur = S.cur.replace(/[\\/]+$/, '');
  const kids = sc.tree.filter((t) => { const p = t.d.replace(/[\\/]+$/, ''); const parent = p.slice(0, Math.max(p.lastIndexOf('\\'), p.lastIndexOf('/'))); return parent.toLowerCase() === cur.toLowerCase() && p.toLowerCase() !== cur.toLowerCase(); }).sort((a, b) => b.s - a.s);
  const here = sc.tree.find((t) => t.d.replace(/[\\/]+$/, '').toLowerCase() === cur.toLowerCase());
  const tot = here ? here.s : sc.total;
  const files = sc.big.filter((b) => { const p = b.f.slice(0, Math.max(b.f.lastIndexOf('\\'), b.f.lastIndexOf('/'))); return p.toLowerCase() === cur.toLowerCase(); }).slice(0, 15);
  const rows = kids.slice(0, 40).map((k) => `<div class="trow" data-dir="${esc(k.d)}"><span>📁</span><span class="tn">${esc(base(k.d) || k.d)}</span><div class="tbar"><i style="width:${Math.max(1, Math.round(k.s / Math.max(1, tot) * 100))}%"></i></div><span class="ts">${fmt(k.s)}</span><span class="tp">${Math.round(k.s / Math.max(1, tot) * 100)} %</span></div>`).join('') +
    files.map((b) => `<div class="trow file"><span>📄</span><span class="tn" title="${esc(b.f)}">${esc(base(b.f))}</span><div class="tbar"><i style="width:${Math.max(1, Math.round(b.s / Math.max(1, tot) * 100))}%"></i></div><span class="ts">${fmt(b.s)}</span><span class="ta"><button data-reveal="${esc(b.f)}" title="Mostrar en la carpeta">📂</button><button data-del="${esc(b.f)}" title="A la Papelera">🗑</button></span></div>`).join('');
  const deep = kids.length === 0 && !files.length;
  $('#treeBox').innerHTML = `<div class="muted" style="margin-bottom:8px">${esc(cur)} · <b>${fmt(tot)}</b>${deep ? '' : ' · haz clic en una carpeta para entrar'}</div><div class="tree">${rows || '<div class="empty">Kitsu detalla hasta 3 niveles de carpetas. Abre esta en el Explorador para ver más.</div>'}</div>`;
  const parts = []; let acc = S.root.replace(/[\\/]+$/, '');
  parts.push(`<button data-crumb="${esc(acc)}">${esc(acc)}</button>`);
  const rel = cur.slice(acc.length).split(/[\\/]/).filter(Boolean);
  for (const r of rel) { acc += '\\' + r; parts.push('›', `<button data-crumb="${esc(acc)}">${esc(r)}</button>`); }
  $('#crumbs').innerHTML = parts.join(' ');
}
document.addEventListener('click', (e) => {
  const d = e.target.closest('[data-dir]'); if (d) { S.cur = d.dataset.dir; renderTree(); return; }
  const c = e.target.closest('[data-crumb]'); if (c) { S.cur = c.dataset.crumb; renderTree(); }
});

// ---------- Archivos pesados ----------
function renderBig() {
  if (!S.scan) return;
  const min = +$('#bigMin').value;
  const list = S.scan.big.filter((b) => b.s >= min);
  $('#bigBox').className = list.length ? 'list' : 'empty';
  $('#bigBox').innerHTML = list.map((b) => `<div class="li"><span>${/\.(mp4|mkv|avi|mov|webm)$/i.test(b.f) ? '🎬' : /\.(zip|rar|7z|iso|tar|gz)$/i.test(b.f) ? '🗜' : /\.(exe|msi)$/i.test(b.f) ? '⚙️' : /\.(vhdx?|vmdk|img|bin)$/i.test(b.f) ? '💿' : '📄'}</span><div class="lp"><b title="${esc(b.f)}">${esc(base(b.f))}</b><small>${esc(b.f)} · ${new Date(b.m).toLocaleDateString('es')}</small></div><span class="lsz">${fmt(b.s)}</span><span class="row"><button class="ghost sm" data-reveal="${esc(b.f)}">📂 Mostrar</button><button class="ghost sm" data-del="${esc(b.f)}">🗑 Papelera</button></span></div>`).join('') || 'No hay archivos de ese tamaño.';
}
$('#bigMin').addEventListener('change', renderBig);
document.addEventListener('click', async (e) => {
  const r = e.target.closest('[data-reveal]'); if (r) { inv('reveal', { file: r.dataset.reveal }); return; }
  const d = e.target.closest('[data-del]'); if (d) {
    const f = d.dataset.del;
    if (!(await ask('¿Enviar a la Papelera?', f + '\n\nPodrás recuperarlo desde la Papelera. El espacio se libera al vaciarla.', 'A la Papelera'))) return;
    const res = await inv('remove', { files: [f] });
    if (res.ok.length) { toast('🗑 Enviado a la Papelera: ' + base(f) + ' · vacíala para liberar el espacio'); refreshRecycleBadge(); S.scan.big = S.scan.big.filter((b) => b.f !== f); renderTree(); renderBig(); } else toast('No pude borrarlo (¿está abierto?)');
  }
});

// ---------- Basura ----------
async function loadJunk() {
  $('#junkBox').className = 'empty'; $('#junkBox').innerHTML = 'Midiendo la basura…<div class="prog"><i></i></div>';
  S.junk = await inv('junk');
  const tot = S.junk.filter((j) => j.safe).reduce((a, j) => a + j.size, 0);
  $('#junkBox').className = '';
  $('#junkBox').innerHTML = `<div class="junktotal"><b>${fmt(tot)}</b><span class="muted">de basura segura encontrada</span></div><div class="list">${S.junk.map((j) => `<label class="li"><input type="checkbox" data-junk="${j.id}" ${j.safe && j.size > 0 && !j.admin ? 'checked' : ''} ${j.size ? '' : 'disabled'}><div class="lp"><b>${esc(j.name)}${j.admin ? '<span class="tag adm">administrador</span>' : ''}${j.safe ? '' : '<span class="tag">definitivo</span>'}</b><small>${esc(j.desc)} · ${j.files.toLocaleString('es')} archivos</small></div><span class="lsz">${fmt(j.size)}</span><span></span></label>`).join('')}</div>`;
  updJunkBtn();
}
function updJunkBtn() { const sel = [...document.querySelectorAll('[data-junk]:checked')]; const sum = sel.reduce((a, c) => a + (S.junk.find((j) => j.id === c.dataset.junk) || {}).size, 0); $('#junkClean').disabled = !sel.length; $('#junkClean').textContent = sel.length ? `🧹 Limpiar ${fmt(sum)}` : '🧹 Limpiar seleccionado'; }
document.addEventListener('change', (e) => { if (e.target.matches('[data-junk]')) updJunkBtn(); if (e.target.matches('[data-dup]')) updDupBtn(); });
$('#junkScan').addEventListener('click', loadJunk);
$('#junkClean').addEventListener('click', async () => {
  const ids = [...document.querySelectorAll('[data-junk]:checked')].map((c) => c.dataset.junk);
  if (ids.includes('recycle') && !(await ask('¿Vaciar la Papelera?', 'Lo que hay en la Papelera se borrará para siempre.', 'Vaciar'))) return;
  $('#junkClean').disabled = true; $('#junkClean').textContent = 'Limpiando…';
  const r = await inv('clean', { ids });
  toast(`✔ Liberados ${fmt(r.freed)}${r.failed ? ` · ${r.failed} archivos en uso se saltaron` : ''}`);
  loadJunk(); loadDrives();
});

// ---------- Duplicados ----------
$('#dupFind').addEventListener('click', async () => {
  if (!S.scan) { toast('Primero analiza una unidad o carpeta en «Resumen»'); tab('resumen'); return; }
  $('#dupBox').className = 'empty'; $('#dupBox').innerHTML = 'Comparando contenidos… (los archivos grandes tardan un poco)<div class="prog"><i></i></div><div class="muted" id="dupLive"></div>';
  S.dups = await inv('dups', { includeSystem: $('#dupSys').checked });
  renderDups();
});
K.on('st:dupprog', (p) => { const el = $('#dupLive'); if (el) el.textContent = `${p.done} / ${p.total} grupos revisados`; });
function renderDups() {
  if (!S.dups.length) { $('#dupBox').className = 'empty'; $('#dupBox').textContent = '🎉 No encontré duplicados (archivos de 1 MB o más).'; updDupBtn(); return; }
  const waste = S.dups.reduce((a, g) => a + g.waste, 0);
  $('#dupBox').className = '';
  $('#dupBox').innerHTML = `<div class="junktotal"><b>${fmt(waste)}</b><span class="muted">repetidos en ${S.dups.length} grupos</span><div class="grow"></div><button class="ghost sm" id="dupAll">Marcar todas las copias</button><button class="ghost sm" id="dupNone">Desmarcar</button></div>` +
    S.dups.slice(0, 300).map((g, gi) => `<div class="dg"><div class="dgh">👯 <b>${fmt(g.size)}</b> × ${g.files.length} copias · se liberan ${fmt(g.waste)}</div>${g.files.map((x, i) => `<label class="li"><input type="checkbox" data-dup="${gi}:${i}" ${i > 0 ? 'checked' : ''}><div class="lp"><b title="${esc(x.f)}">${esc(base(x.f))}</b><small>${esc(x.f)}</small></div><span class="lsz">${i === 0 ? '<span class="keep">se conserva</span>' : new Date(x.m).toLocaleDateString('es')}</span><button class="ghost sm" data-reveal="${esc(x.f)}">📂</button></label>`).join('')}</div>`).join('');
  updDupBtn();
}
function updDupBtn() { const sel = [...document.querySelectorAll('[data-dup]:checked')]; const sum = sel.reduce((a, c) => { const [g] = c.dataset.dup.split(':'); return a + S.dups[+g].size; }, 0); $('#dupDel').disabled = !sel.length; $('#dupDel').textContent = sel.length ? `🗑 Borrar ${sel.length} (${fmt(sum)})` : '🗑 Borrar seleccionados'; }
document.addEventListener('click', (e) => {
  if (e.target.id === 'dupAll') { document.querySelectorAll('[data-dup]').forEach((c) => { c.checked = !c.dataset.dup.endsWith(':0'); }); updDupBtn(); }
  if (e.target.id === 'dupNone') { document.querySelectorAll('[data-dup]').forEach((c) => { c.checked = false; }); updDupBtn(); }
});
$('#dupDel').addEventListener('click', async () => {
  const sel = [...document.querySelectorAll('[data-dup]:checked')].map((c) => { const [g, i] = c.dataset.dup.split(':').map(Number); return { g, i }; });
  const groupsAll = new Set(); for (const s of sel) { const g = S.dups[s.g]; if (sel.filter((x) => x.g === s.g).length >= g.files.length) groupsAll.add(s.g); }
  if (groupsAll.size) { toast('En algún grupo marcaste TODAS las copias: deja al menos una.'); return; }
  const files = sel.map((s) => S.dups[s.g].files[s.i].f);
  const mode = await ask(`¿Borrar ${files.length} copias repetidas?`, 'Se envían a la Papelera (recuperables). Para liberar el espacio de inmediato, vacía la Papelera desde «Basura».\n\nSiempre queda una copia de cada archivo.', 'A la Papelera');
  if (!mode) return;
  $('#dupDel').disabled = true; $('#dupDel').textContent = 'Borrando…';
  const r = await inv('remove', { files });
  const gone = new Set(r.ok.map((x) => x.f.toLowerCase()));
  S.dups = S.dups.map((g) => ({ ...g, files: g.files.filter((x) => !gone.has(x.f.toLowerCase())) })).filter((g) => g.files.length > 1).map((g) => ({ ...g, waste: g.size * (g.files.length - 1) }));
  toast(`🗑 ${r.ok.length} copias a la Papelera (${fmt(r.ok.reduce((a, x) => a + x.s, 0))}) · vacíala en «Papelera» para liberar el espacio${r.bad.length ? ` · ${r.bad.length} no se pudieron` : ''}`); refreshRecycleBadge();
  renderDups();
});

// ---------- Procesos ----------
async function loadProcs() {
  const list = await inv('procs');
  $('#procBox').className = 'list';
  $('#procBox').innerHTML = list.map((p) => `<div class="li"><span>${p.system ? '🛡' : '🧩'}</span><div class="lp"><b>${esc(p.name)}</b><small>${esc(p.title || '')} · PID ${p.pid} · CPU ${p.cpu} s</small></div><span class="lsz">${fmt(p.mem)}</span><span>${p.system ? '<span class="tag">sistema</span>' : `<button class="ghost sm" data-kill="${p.pid}" data-name="${esc(p.name)}">Cerrar</button>`}</span></div>`).join('');
}
$('#procReload').addEventListener('click', loadProcs);
document.addEventListener('click', async (e) => { const k = e.target.closest('[data-kill]'); if (!k) return; if (!(await ask('¿Cerrar ' + k.dataset.name + '?', 'Si tiene trabajo sin guardar, se perderá.', 'Cerrar'))) return; const ok = await inv('kill', { pid: +k.dataset.kill }); toast(ok ? '✔ Cerrado ' + k.dataset.name : 'No se pudo cerrar'); loadProcs(); });

// ---------- Memoria ----------
async function loadMem() {
  const m = await inv('mem');
  $('#memBox').innerHTML = `<div class="mcell"><h4>RAM</h4><div class="v">${fmt(m.ramTotal - m.ramFree)} <span class="muted">/ ${fmt(m.ramTotal)}</span></div><div class="bar"><i style="width:${Math.round((1 - m.ramFree / m.ramTotal) * 100)}%"></i></div></div>
    <div class="mcell"><h4>VRAM ${esc(m.gpu || '')}</h4><div class="v">${m.vramTotal ? fmt(m.vramUsed) + ' <span class="muted">/ ' + fmt(m.vramTotal) + '</span>' : '—'}</div><div class="bar"><i style="width:${m.vramTotal ? Math.round(m.vramUsed / m.vramTotal * 100) : 0}%"></i></div>${m.model ? `<div class="muted" style="margin-top:6px">🧠 IA cargada: ${esc(m.model)}</div>` : '<div class="muted" style="margin-top:6px">🧠 Ninguna IA cargada</div>'}</div>`;
}
async function doFree(closeOllama) {
  $('#freeBtn').disabled = true; $('#freeBtn').textContent = 'Liberando…';
  const r = await inv('free', { closeOllama });
  $('#freeBtn').disabled = false; $('#freeBtn').textContent = '🧹 Liberar ahora';
  $('#freeRes').innerHTML = `<div class="freeok">✔ <b>RAM:</b> +${fmt(r.ramFreed)} libres (ahora ${fmt(r.after.ramFree)} disponibles) · <b>VRAM:</b> −${fmt(r.vramFreed)}${closeOllama ? ' · Ollama cerrado (se abre solo cuando lo necesites)' : ''}</div>`;
  loadMem();
}
$('#freeBtn').addEventListener('click', () => doFree(false));
$('#freeOllama').addEventListener('click', () => doFree(true));

// ---------- Automático ----------
async function loadAuto() {
  const a = await inv('auto');
  $('#autoOn').checked = !!a.weekly; $('#autoWarn').checked = a.warn !== false; $('#autoOllama').checked = a.closeOllama !== false;
  $('#autoLast').textContent = a.last ? `Última limpieza automática: ${new Date(a.last).toLocaleString('es')} · liberó ${fmt(a.lastFreed || 0)}` : 'Todavía no se ha hecho ninguna limpieza automática.';
}
['autoOn', 'autoWarn', 'autoOllama'].forEach((id) => $('#' + id).addEventListener('change', () => { inv('setAuto', { weekly: $('#autoOn').checked, warn: $('#autoWarn').checked, closeOllama: $('#autoOllama').checked }).then(() => toast('Guardado')); }));

// ---------- Papelera ----------
async function refreshRecycleBadge() { try { RB = await inv('recycle'); const b = $('#rbBadge'); b.hidden = !RB.total; b.textContent = fmt(RB.total); loadDrives(); } catch (e) {} }
async function loadRecycle() {
  $('#rbBox').className = 'empty'; $('#rbBox').innerHTML = 'Leyendo la Papelera…<div class="prog"><i></i></div>';
  RB = await inv('recycle');
  const b = $('#rbBadge'); b.hidden = !RB.total; b.textContent = fmt(RB.total);
  $('#rbEmpty').disabled = !RB.items.length;
  if (!RB.items.length) { $('#rbBox').innerHTML = '🎉 La Papelera está vacía.'; updRb(); return; }
  $('#rbBox').className = '';
  $('#rbBox').innerHTML = `<div class="rbtot"><b>${fmt(RB.total)}</b><span class="muted">en ${RB.items.length} elementos</span>${Object.entries(RB.byDrive).map(([d, v]) => `<span class="chipd">${esc(d)} ${fmt(v)}</span>`).join('')}<div class="grow"></div><button class="ghost sm" id="rbAll">Marcar todo</button><button class="ghost sm" id="rbNone">Desmarcar</button></div><div class="list">${RB.items.slice(0, 500).map((it, i) => `<label class="li"><input type="checkbox" data-rb="${i}"><div class="lp"><b title="${esc(it.name)}">${esc(it.name)}</b><small>de ${esc(it.from || '?')} · borrado ${esc(it.when || '')}</small></div><span class="lsz">${fmt(it.size)}</span><span class="row"><button class="ghost sm" data-rbone="restore" data-i="${i}" title="Restaurar a su carpeta">↩</button><button class="ghost sm" data-rbone="del" data-i="${i}" title="Eliminar para siempre">✖</button></span></label>`).join('')}</div>`;
  updRb();
}
const rbSel = () => [...document.querySelectorAll('[data-rb]:checked')].map((c) => RB.items[+c.dataset.rb]);
function updRb() { const n = document.querySelectorAll('[data-rb]:checked').length; $('#rbRestore').disabled = !n; $('#rbDel').disabled = !n; $('#rbDel').textContent = n ? `✖ Eliminar ${n} (${fmt(rbSel().reduce((a, x) => a + x.size, 0))})` : '✖ Eliminar seleccionados'; $('#rbRestore').textContent = n ? `↩ Restaurar ${n}` : '↩ Restaurar seleccionados'; }
document.addEventListener('change', (e) => { if (e.target.matches('[data-rb]')) updRb(); });
async function rbRestore(items) { const r = await inv('recycleRestore', { items }); toast(`↩ Restaurados ${r.ok.length}${r.bad.length ? ` · ${r.bad.length} no se pudieron` : ''}`); loadRecycle(); loadDrives(); }
async function rbDelete(items) {
  const sz = items.reduce((a, x) => a + x.size, 0);
  if (!(await ask(`¿Eliminar para siempre ${items.length} elemento(s)?`, `Se liberarán ${fmt(sz)}. No se puede deshacer.`, 'Eliminar'))) return;
  const r = await inv('recycleDelete', { items }); toast(`✔ Liberados ${fmt(r.freed)}${r.bad.length ? ` · ${r.bad.length} no se pudieron` : ''}`); loadRecycle(); loadDrives();
}
async function rbEmpty(drive) {
  const tot = drive ? (RB && RB.byDrive[drive.slice(0, 2).toUpperCase()]) || 0 : (RB && RB.total) || 0;
  if (!(await ask(drive ? `¿Vaciar la Papelera de ${drive.slice(0, 2)}?` : '¿Vaciar toda la Papelera?', `Se borrará para siempre lo que hay en ella${tot ? ` y se liberarán unos ${fmt(tot)}` : ''}. No se puede deshacer.`, 'Vaciar'))) return;
  $('#rbEmpty').disabled = true; $('#rbEmpty').textContent = 'Vaciando…';
  const r = await inv('recycleEmpty', { drive: drive ? drive.slice(0, 1) : '' });
  $('#rbEmpty').textContent = '🗑 Vaciar papelera';
  toast(`🗑 Papelera vaciada · liberados ${fmt(r.freed)}`); refreshRecycleBadge(); if ($('#p-papelera').classList.contains('on')) loadRecycle();
}
document.addEventListener('click', (e) => {
  if (e.target.id === 'rbAll') { document.querySelectorAll('[data-rb]').forEach((c) => { c.checked = true; }); updRb(); }
  if (e.target.id === 'rbNone') { document.querySelectorAll('[data-rb]').forEach((c) => { c.checked = false; }); updRb(); }
  const one = e.target.closest('[data-rbone]'); if (one) { e.preventDefault(); const it = RB.items[+one.dataset.i]; if (one.dataset.rbone === 'restore') rbRestore([it]); else rbDelete([it]); return; }
  const em = e.target.closest('[data-rbempty]'); if (em) { rbEmpty(em.dataset.rbempty); return; }
  const gt = e.target.closest('[data-gotab]'); if (gt) tab(gt.dataset.gotab);
});
$('#rbReload').addEventListener('click', loadRecycle);
$('#rbRestore').addEventListener('click', () => rbRestore(rbSel()));
$('#rbDel').addEventListener('click', () => rbDelete(rbSel()));
$('#rbEmpty').addEventListener('click', () => rbEmpty(''));

loadDrives().then(() => { if (location.hash === '#basura') tab('basura'); refreshRecycleBadge(); });

