const $ = (id) => document.getElementById(id);
const esc = (t) => (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let isLive = false;
const transcriptEl = $('transcript');
let transcriptText = '';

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
window.tr.onLiveSeg((d) => addSeg(d.t, true));
window.tr.onFileSeg((d) => addSeg(d.text, false));
window.tr.onFileDone((d) => { $('status').textContent = '✓ Transcrito: ' + d.file; });
window.tr.onSummary((d) => {
  const hint = $('summary').querySelector('.hint'); if (hint) hint.remove();
  $('summary').textContent = d.topics || '(sin temas aún)';
});

$('bLive').onclick = () => { if (isLive) window.tr.liveStop(); else window.tr.liveStart(); };
$('bFile').onclick = () => window.tr.pickFile();
$('bClear').onclick = () => { transcriptEl.innerHTML = '<div class="hint">Limpio. Listo para transcribir.</div>'; transcriptText = ''; $('summary').innerHTML = '<div class="hint">Aquí verás los temas.</div>'; };
$('bCopyT').onclick = () => window.tr.copy(transcriptText);
$('bCopyS').onclick = () => window.tr.copy($('summary').textContent || '');
$('bClose').onclick = () => window.tr.close();
