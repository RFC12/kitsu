const $ = (id) => document.getElementById(id);
const esc = (t) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let isLive = false;
const transcriptEl = $('transcript');
let transcriptText = '';
let partialEl = null;

function ensurePartial() {
  if (!partialEl) {
    const hint = transcriptEl.querySelector('.hint'); if (hint) hint.remove();
    partialEl = document.createElement('div');
    partialEl.className = 'seg partial';
    transcriptEl.appendChild(partialEl);
  }
  return partialEl;
}

// Texto PROVISIONAL en vivo (se va reescribiendo mientras habla), con cursor.
function setPartial(text) {
  const el = ensurePartial();
  el.innerHTML = '';
  el.appendChild(document.createTextNode(text || ''));
  const cur = document.createElement('span'); cur.className = 'cursor'; cur.textContent = '▍';
  el.appendChild(cur);
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
}

// Confirma la frase: la línea provisional pasa a definitiva.
function commitSeg(text) {
  if (!text) { if (partialEl) { partialEl.remove(); partialEl = null; } return; }
  const el = partialEl || (function () { const d = document.createElement('div'); d.className = 'seg'; transcriptEl.appendChild(d); return d; })();
  el.className = 'seg fresh';
  el.textContent = text;
  partialEl = null;
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
  transcriptText += (transcriptText ? ' ' : '') + text;
}

function addSeg(text, fresh) {
  if (!text) return;
  const hint = transcriptEl.querySelector('.hint'); if (hint) hint.remove();
  const div = document.createElement('div');
  div.className = 'seg' + (fresh ? ' fresh' : '');
  div.textContent = text;
  transcriptEl.appendChild(div);
  transcriptEl.scrollTop = transcriptEl.scrollHeight;
  transcriptText += (transcriptText ? ' ' : '') + text;
}

function setStatus(s) {
  if (s.msg) $('status').textContent = s.msg;
  if (s.info) $('engine').textContent = s.info;
  if (s.error) {
    const map = { nostt: 'Falta instalar el motor (ejecuta INSTALAR-TRANSCRIPCION.bat)', spawn: 'No pude iniciar el motor' };
    $('status').textContent = '⚠️ ' + (map[s.error] || s.error);
  }
  if (typeof s.live === 'boolean') { isLive = s.live; $('bLive').classList.toggle('on', isLive); $('bLive').textContent = isLive ? '⏹️ Detener escucha' : '🎙️ Escuchar mi PC (en vivo)'; }
}

window.tr.onStatus(setStatus);
window.tr.onLivePartial((d) => setPartial(d.t));
window.tr.onLiveSeg((d) => commitSeg(d.t));
window.tr.onFileSeg((d) => addSeg(d.text, false));
window.tr.onFileDone((d) => { $('status').textContent = '✓ Transcrito: ' + d.file; });
let summaryText = '';
function renderSummary(t) {
  // Markdown ligero y seguro: escapar, luego **negrita** y encabezados con emoji.
  let h = esc(t);
  h = h.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
  h = h.replace(/^(\s*)([📌🗂️✅📝🧠].*)$/gm, '$1<span class="sh">$2</span>');
  $('summary').innerHTML = h;
}
window.tr.onSummary((d) => {
  if (d.cleared) { summaryText = ''; $('summary').innerHTML = '<div class="hint">Aquí verás los temas.</div>'; return; }
  if (d.topics) { summaryText = d.topics; renderSummary(d.topics); return; }
  if (d.note) { $('summary').innerHTML = '<div class="hint">' + esc(d.note) + '</div>'; }
});

$('bLive').onclick = () => { if (isLive) window.tr.liveStop(); else window.tr.liveStart(); };
$('bFile').onclick = () => window.tr.pickFile();
$('bClear').onclick = () => { transcriptEl.innerHTML = '<div class="hint">Limpio. Listo para transcribir.</div>'; transcriptText = ''; partialEl = null; $('summary').innerHTML = '<div class="hint">Aquí verás los temas.</div>'; window.tr.clear(); };
$('bCopyT').onclick = () => window.tr.copy(transcriptText);
$('bCopyS').onclick = () => window.tr.copy(summaryText || $('summary').textContent || '');
$('bSum').onclick = () => { const t = ($('pasteBox') && $('pasteBox').value || '').trim(); window.tr.summarize(t); };
$('bClose').onclick = () => window.tr.close();

// ---- Arrastrar y soltar un audio/vídeo en cualquier parte del panel ----
const AV = /\.(ogg|opus|mp3|m4a|wav|aac|flac|wma|mp4|mkv|webm|mov|avi|3gp|amr|ac3|aiff)$/i;
const drop = document.createElement('div');
drop.id = 'dropzone';
drop.textContent = '🎧 Suelta aquí tu audio o vídeo para transcribir';
document.body.appendChild(drop);
let dragDepth = 0;
window.addEventListener('dragenter', (e) => { e.preventDefault(); dragDepth++; drop.classList.add('show'); });
window.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('dragleave', (e) => { e.preventDefault(); if (--dragDepth <= 0) { dragDepth = 0; drop.classList.remove('show'); } });
window.addEventListener('drop', (e) => {
  e.preventDefault(); dragDepth = 0; drop.classList.remove('show');
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (!f) return;
  const p = f.path || (window.tr.pathFor && window.tr.pathFor(f)) || '';
  if (!p) { setStatus({ error: 'No pude leer la ruta del archivo' }); return; }
  if (!AV.test(p)) { setStatus({ msg: '⚠️ Eso no parece un audio o vídeo' }); return; }
  window.tr.dropFile(p);
});
