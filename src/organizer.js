const O = window.kitsuOrg;
const $ = (id) => document.getElementById(id);
const esc = (t) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const GICON = { Universidad: '🎓', Trabajo: '💼', Gaming: '🎮', Desarrollo: '💻', Comunicación: '💬', Herramientas: '🛠️', Sistema: '🖥️', Productividad: '📊', Internet: '🌐', Personalización: '🎨', Aplicaciones: '🚀', Documentos: '📄', Multimedia: '🎬', Comprimidos: '🗜️', Carpetas: '📁', Otros: '📦' };
const GCOLOR = { Gaming: '#A855F7', Desarrollo: '#3B82F6', 'Comunicación': '#14B8A6', Herramientas: '#F59E0B', Sistema: '#64748B', Internet: '#06B6D4', Multimedia: '#EC4899', Productividad: '#22C55E', 'Personalización': '#C084FC', Universidad: '#6366F1', Trabajo: '#0EA5E9', Documentos: '#EAB308', Comprimidos: '#B45309', Carpetas: '#F59E0B', Aplicaciones: '#8B5CF6', Otros: '#94A3B8' };
const col = (n) => GCOLOR[n] || '#E8C45C';

function render(state) {
  const n = state.count || 0;
  $('summary').innerHTML = `Encontré <b>${n}</b> elemento${n === 1 ? '' : 's'} en tu escritorio.`;
  const plan = state.plan || { groups: [] };

  // tarjetas de grupos sugeridos (con color de categoría)
  $('groups').innerHTML = plan.groups.length
    ? plan.groups.map((g) => { const c = col(g.name); return `<div class="gcard" style="border-color:${c};box-shadow:0 4px 12px rgba(0,0,0,.3),inset 3px 0 0 ${c}"><div class="gname" style="color:${c}"><span class="gicon">${GICON[g.name] || '📦'}</span>${esc(g.name)}</div><div class="gcount">${g.items.length} elemento${g.items.length === 1 ? '' : 's'}</div></div>`; }).join('')
    : '<div class="empty">No encontré elementos sueltos que agrupar 🍃</div>';

  // vista previa con items
  $('preview').innerHTML = plan.groups.map((g) => `
    <div class="pgroup" style="border-left:3px solid ${col(g.name)}">
      <h4 style="color:${col(g.name)}">${GICON[g.name] || '📦'} ${esc(g.name)} <span class="c">· ${g.items.length}</span></h4>
      <div class="pitems">
        ${g.items.slice(0, 40).map((it) => `<span class="pitem">${it.icon ? `<img src="${it.icon}">` : '📄'}<span class="nm">${esc(it.displayName || it.fileName || '')}</span></span>`).join('')}
        ${g.items.length > 40 ? `<span class="pitem">+${g.items.length - 40} más…</span>` : ''}
      </div>
    </div>`).join('');

  $('bApply').textContent = state.applied ? '✨ Reorganizar' : '✨ Aplicar';

  // reflejar modo/estado
  if (state.preset) $('preset').value = state.preset;
  $('cActive').checked = !!state.active;
  $('cHide').checked = state.hideNative !== false;
  $('cEmbed').checked = state.embed !== false;
  $('cAutoApps').checked = state.autoApps !== false;
  $('cLock').checked = !!state.locked;
  $('hostWarn').hidden = state.hostAvailable !== false;
}

O.onState(render);
O.onApplied(() => { flash($('bApply'), '✔ Aplicado'); });
O.onUndone((r) => { flash($('bUndo'), r && r.undone ? '✔ Deshecho' : 'Nada que deshacer'); setTimeout(() => O.analyze(), 400); });

function flash(btn, txt) { const old = btn.textContent; btn.textContent = txt; setTimeout(() => { btn.textContent = old; }, 1300); }

$('bAnalyze').onclick = () => { $('summary').textContent = 'Analizando… 🔎'; O.analyze(); };
$('bPreview').onclick = async () => { const p = await O.preview(); flash($('bPreview'), `👁️ ${p.groups.length} grupos`); };
$('bApply').onclick = () => O.apply();
$('bUndo').onclick = () => O.undo();
$('bSave').onclick = () => { O.saveLayout(); flash($('bSave'), '💾 Guardado'); };
$('bClose').onclick = () => O.close();
$('preset').onchange = () => O.setPreset($('preset').value);

// modos
$('cActive').onchange = () => O.setActive($('cActive').checked);
$('cHide').onchange = () => O.setHideNative($('cHide').checked);
$('cEmbed').onchange = () => O.setEmbed($('cEmbed').checked);
$('cAutoApps').onchange = () => O.setAutoApps($('cAutoApps').checked);
$('cLock').onchange = () => O.setLocked($('cLock').checked);
$('bResetKitsu').onclick = () => { if (confirm('¿Restablecer el diseño de Kitsu? Se borran los grupos y posiciones (NO se borra ningún archivo).')) O.resetKitsu(); };
$('bRestoreNative').onclick = () => { O.restoreNative(); flash($('bRestoreNative'), '🪟 Escritorio restaurado'); };
