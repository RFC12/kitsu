// Ventana de actualización de Kitsu: progreso real, suavizado, con fases y novedades.
const $ = (id) => document.getElementById(id);
const card = $('card');
let real = 0, shown = 0, phase = 'checking', notesSet = '';
const fmtB = (b) => { b = +b || 0; if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB'; if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB'; if (b >= 1024) return (b / 1024).toFixed(0) + ' KB'; return b + ' B'; };
const fmtT = (s) => { if (s == null || !isFinite(s)) return ''; if (s < 60) return 'quedan ' + Math.max(1, Math.round(s)) + ' s'; const m = Math.floor(s / 60), r = Math.round(s % 60); return 'quedan ' + m + ' min ' + (r ? r + ' s' : ''); };
const ORDER = ['downloading', 'ready', 'installing', 'restart'];

function stepState(cur) {
  const idx = { checking: -1, downloading: 0, ready: 1, countdown: 2, installing: 2, done: 4, uptodate: 4, error: -1 }[cur] ?? -1;
  document.querySelectorAll('.steps li').forEach((li, i) => { li.classList.toggle('ok', i < idx); li.classList.toggle('on', i === idx); });
}
function show(ids) { ['laterBtn', 'retryBtn', 'nowBtn', 'okBtn'].forEach((id) => { $(id).hidden = !ids.includes(id); }); }

function render(s) {
  phase = s.phase; card.dataset.phase = phase;
  const v = s.version ? 'v' + s.version : '';
  const cur = s.current ? 'v' + s.current : '';
  $('msg').className = 'msg';
  if (s.notes && s.notes !== notesSet) { notesSet = s.notes; $('notes').textContent = s.notes; $('notesBox').hidden = false; }
  if (typeof s.auto === 'boolean') $('autoChk').checked = s.auto;
  stepState(phase);
  if (phase !== 'downloading') { $('speedTxt').textContent = ''; $('etaTxt').textContent = ''; }
  switch (phase) {
    case 'checking': $('title').textContent = 'Buscando actualizaciones…'; $('sub').textContent = 'Versión actual ' + cur; real = 0; $('msg').textContent = ''; show([]); break;
    case 'downloading':
      $('title').textContent = 'Descargando Kitsu ' + v; $('sub').textContent = cur + ' → ' + v + ' · desde GitHub';
      real = s.percent || 0;
      $('sizeTxt').textContent = s.total ? fmtB(s.transferred) + ' de ' + fmtB(s.total) : 'Conectando…';
      $('speedTxt').textContent = s.bps ? fmtB(s.bps) + '/s' : '';
      $('etaTxt').textContent = fmtT(s.eta);
      $('msg').textContent = 'Puedes seguir usando Kitsu; solo se descargan las partes que cambiaron.'; show([]); break;
    case 'ready':
      real = 100; $('title').textContent = 'Kitsu ' + v + ' descargado ✓'; $('sub').textContent = 'Verificado (firma SHA-512)';
      $('speedTxt').textContent = $('etaTxt').textContent = '';
      $('msg').textContent = s.deferred ? 'Se instalará al cerrar Kitsu, o reinicia ahora.' : 'Preparando instalación…'; show(['nowBtn']); break;
    case 'countdown':
      real = 100; $('title').textContent = 'Instalando Kitsu ' + v + ' en ' + s.left + ' s'; $('sub').textContent = 'Se cerrará y volverá a abrirse solo';
      $('msg').textContent = 'Guarda lo que estés escribiendo. Tus proyectos, chats y ajustes se conservan.'; show(['laterBtn', 'nowBtn']); break;
    case 'installing':
      $('title').textContent = 'Instalando Kitsu ' + v + '…'; $('sub').textContent = 'Kitsu se reiniciará en unos segundos'; $('pct').textContent = '—';
      $('msg').textContent = ''; show([]); break;
    case 'done':
      real = 100; shown = 100; $('title').textContent = '¡Kitsu actualizado a ' + v + '!'; $('sub').textContent = (s.from ? 'v' + s.from + ' → ' : '') + v + (s.took ? ' · instalado en ' + Math.round(s.took / 1000) + ' s' : '');
      $('sizeTxt').textContent = ''; $('msg').textContent = 'Todo listo. Estas son las novedades:'; if ($('notesBox').hidden === false) $('notesBox').open = true; show(['okBtn']); break;
    case 'uptodate':
      real = 100; $('title').textContent = 'Ya tienes la última versión'; $('sub').textContent = 'Kitsu ' + cur + ' ✨'; $('sizeTxt').textContent = ''; $('msg').textContent = 'Kitsu revisa GitHub cada 30 minutos y se actualiza solo.'; show(['okBtn']); setTimeout(() => window.kitsu.send('up:hide'), 6000); break;
    case 'error':
      $('title').textContent = 'No se pudo actualizar'; $('sub').textContent = cur; $('msg').textContent = s.error || 'Error desconocido'; $('msg').className = 'msg err'; show(['retryBtn']); break;
  }
}

// suavizado: la barra nunca salta, se desliza hacia el valor real
function frame() {
  if (phase !== 'checking' && phase !== 'installing') {
    shown += (real - shown) * 0.12; if (Math.abs(real - shown) < 0.05) shown = real;
    $('fill').style.width = shown.toFixed(2) + '%';
    $('pct').textContent = shown >= 99.95 ? '100' : shown.toFixed(shown < 10 ? 1 : 0);
    $('arc').style.strokeDashoffset = (125.7 * (1 - shown / 100)).toFixed(1);
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

$('hideBtn').onclick = () => window.kitsu.send('up:hide');
$('okBtn').onclick = () => window.kitsu.send('up:hide');
$('nowBtn').onclick = () => window.kitsu.send('up:install');
$('laterBtn').onclick = () => window.kitsu.send('up:later');
$('retryBtn').onclick = () => window.kitsu.send('up:check');
$('autoChk').onchange = (e) => window.kitsu.send('up:auto', e.target.checked);
window.kitsu.on('up:state', render);
window.kitsu.invoke('up:get').then((s) => s && render(s));
