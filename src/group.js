const G = window.kitsuGroup;
const $ = (id) => document.getElementById(id);
const esc = (t) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
let gid = null, collapsed = false;

const FB = { folder: '📁', shortcut: '🚀', file: '📄' };
// paleta profesional por categoría
const COLORS = { Gaming: '#A855F7', Desarrollo: '#3B82F6', 'Comunicación': '#14B8A6', Herramientas: '#F59E0B', Sistema: '#64748B', Internet: '#06B6D4', Multimedia: '#EC4899', Productividad: '#22C55E', 'Personalización': '#C084FC', Universidad: '#6366F1', Trabajo: '#0EA5E9', Documentos: '#EAB308', Comprimidos: '#B45309', Carpetas: '#F59E0B', Aplicaciones: '#8B5CF6', Otros: '#94A3B8' };

G.onData((d) => {
  gid = d.id;
  collapsed = !!d.collapsed;
  document.documentElement.style.setProperty('--accent', COLORS[d.name] || '#E8C45C');   // color de la categoría
  $('title').textContent = d.name || 'Grupo';
  document.title = 'Kitsu · ' + (d.name || '');
  document.body.classList.toggle('collapsed', collapsed);
  const items = d.items || [];
  $('items').innerHTML = items.map((it) => {
    const ico = it.icon ? `<img src="${it.icon}" alt="">` : `<span class="fallback">${FB[it.itemType] || '📄'}</span>`;
    const isNew = it.isNew && it.firstSeen && (Date.now() - it.firstSeen < 48 * 3600 * 1000);
    return `<div class="item${isNew ? ' isnew' : ''}" data-id="${esc(it.id || '')}" data-path="${esc(it.path)}" data-name="${esc(it.displayName || it.fileName || '')}" title="${esc(it.displayName || '')}">${ico}<span class="nm">${esc(it.displayName || it.fileName || '')}</span></div>`;
  }).join('') || '<div style="padding:10px;color:#b79a5a;font-size:12px">Vacío</div>';
  const CATS = 'Gaming, Desarrollo, Comunicación, Herramientas, Sistema, Internet, Multimedia, Productividad, Universidad, Trabajo, Documentos, Aplicaciones, Otros';
  for (const el of document.querySelectorAll('.item')) {
    el.ondblclick = () => G.openItem(el.dataset.path);
    el.oncontextmenu = (e) => { e.preventDefault(); const c = prompt('Mover "' + el.dataset.name + '" a qué grupo?\n(' + CATS + ')'); if (c && c.trim()) G.moveItem(gid, el.dataset.id, c.trim()); };
  }
  applyFilter();
});

// ---------- buscador por grupo ----------
function applyFilter() {
  const q = ($('search').value || '').trim().toLowerCase();
  for (const el of document.querySelectorAll('.item')) {
    const nm = (el.dataset.name || '').toLowerCase();
    el.classList.toggle('hide', q && !nm.includes(q));
  }
}
$('search').addEventListener('input', applyFilter);
// ---------- añadir app manualmente ----------
$('bAdd').onclick = () => G.addApp(gid);

// doble clic en la cabecera = plegar/desplegar
$('head').addEventListener('dblclick', (e) => {
  if (e.target.id === 'bClose') return;
  collapsed = !collapsed;
  document.body.classList.toggle('collapsed', collapsed);
  G.collapse(gid, collapsed);
});
$('bClose').onclick = (e) => { e.stopPropagation(); G.close(gid); };   // X = ocultar el grupo (no borra nada)
// Clic derecho en la cabecera = eliminar el grupo (los items quedan sin organizar; NO borra archivos)
$('head').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  if (confirm('¿Eliminar este grupo? Los elementos quedan sin organizar. No se borra ningún archivo.')) G.remove(gid);
});
$('bClose').title = 'Ocultar grupo (clic derecho en el título: eliminar)';
