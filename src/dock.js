const K = window.kitsu;
const $ = (id) => document.getElementById(id);
let cfg = {};

// ---------- preferencias de voz (solo en este PC) ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch {} }
};

// ---------- barra ----------
$('cmdForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const t = $('cmd').value.trim();
  if (!t) return;
  $('cmd').value = '';
  hardStopAudio();                     // corta la voz anterior AL INSTANTE (sin esperar al IPC)
  addMsg('me', t);                     // el chat de Kitsu es la IA local (Ollama)
  const r = await K.input(t);
  if (r && r.done && r.say) addMsg('kitsu', r.say);   // comando directo con respuesta
  else if (!r || !r.done) showTyping();               // consulta: pensando… (se limpia al responder)
});
$('bClose').onclick = () => K.hide();
$('bExpand').onclick = () => K.expand();
$('bHome').onclick = () => clearChat();
$('bSpeak').onclick = () => { if (document.body.classList.contains('speaking')) stopSpeaking(); else if (lastAnswer) speak(lastAnswer); };
$('bSettings').onclick = () => toggleSettings();
$('bDone').onclick = () => toggleSettings(false);
$('bExt').onclick = () => K.openExtensionFolder();
$('bMic').onclick = toggleMic;
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (!$('settings').hidden) toggleSettings(false); else K.hide(); }
});

K.onNote((t) => K.say(t));
K.onExpanded((v) => { $('bExpand').textContent = v ? '⤡' : '⤢'; });
K.onSettings((open) => { if (!open) toggleSettings(false, true); });

// ---------- ajustes ----------
function toggleSettings(open, silent) {
  const show = open === undefined ? $('settings').hidden : open;
  $('settings').hidden = !show;
  if (!silent) K.settings(show);
  if (show) fillSettings();
}

async function fillSettings() {
  document.querySelectorAll('[data-k]').forEach((el) => { el.checked = !!cfg[el.dataset.k]; });
  $('userName').value = cfg.userName || '';
  $('voiceEngine').value = cfg.voiceEngine || 'auto';
  refreshPiper();
  updateWatchLbl();
  renderWardrobe();
  fillBrain();
  $('gStatus').textContent = '';
  $('tAction').onchange();
  tasks = await K.getTasks();
  renderTasks();
  $('idleSecs').value = cfg.idleSecs || 30;
  $('idleSecsV').textContent = cfg.idleSecs || 30;
  $('rate').value = store.get('rate', '1.05');
  const sel = $('voice');
  const voices = speechSynthesis.getVoices();
  sel.innerHTML = '<option value="">Automática según el idioma</option>' +
    voices.map((v) => `<option value="${v.name.replace(/"/g, '&quot;')}">${v.name} (${v.lang})</option>`).join('');
  sel.value = store.get('voice', '');
}

document.querySelectorAll('[data-k]').forEach((el) => {
  el.addEventListener('change', async () => { cfg = await K.setConfig({ [el.dataset.k]: el.checked }); });
});
let nameTimer = null;
$('userName').oninput = () => { clearTimeout(nameTimer); nameTimer = setTimeout(async () => { cfg = await K.setConfig({ userName: $('userName').value.trim() }); }, 500); };
// ---------- motor de voz / Piper ----------
async function refreshPiper() {
  const eng = $('voiceEngine').value;
  $('piperBox').style.display = (eng === 'piper' || eng === 'auto') ? '' : 'none';
  try {
    const info = await K.piperInfo();
    $('piperStatus').textContent = info.ready
      ? '✔ Piper listo: ' + (info.voice.split(/[\\/]/).pop() || 'voz cargada')
      : 'Aún no detecto Piper. Pon piper.exe y una voz .onnx en la carpeta.';
  } catch {}
}
$('voiceEngine').onchange = async () => { cfg = await K.setConfig({ voiceEngine: $('voiceEngine').value }); refreshPiper(); };
$('bPiperFolder').onclick = () => K.openPiperFolder();
$('bPiperVoice').onclick = async () => { const v = await K.pickPiperVoice(); if (v) refreshPiper(); };

$('idleSecs').oninput = () => { $('idleSecsV').textContent = $('idleSecs').value; };
$('idleSecs').onchange = async () => { cfg = await K.setConfig({ idleSecs: parseInt($('idleSecs').value, 10) }); };

// ---------- tareas programadas ----------
let tasks = [];
const DAY_NAMES = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
const ACTION_LBL = { say: 'Recordar', open: 'Abrir', search: 'Buscar', ask: 'Preguntar a Kitsu', clean: 'Limpiar temporales', diag: 'Diagnóstico' };

function taskLabel(t) {
  const base = ACTION_LBL[t.action] || t.action;
  const arg = t.arg ? ': ' + t.arg : '';
  let when = t.once ? 'una vez' : (!t.days || !t.days.length) ? 'cada día' : t.days.map(d => DAY_NAMES[d]).join(' ');
  return `${base}${arg} · ${when}`;
}

function renderTasks() {
  const box = $('taskList');
  if (!tasks.length) { box.innerHTML = '<div class="empty">Sin tareas todavía 🍃</div>'; return; }
  box.innerHTML = '';
  tasks.forEach((t, i) => {
    const row = document.createElement('div');
    row.className = 'task' + (t.enabled ? '' : ' off');
    row.innerHTML = `<span class="t-time">${t.time}</span><span class="t-label"></span>
      <input type="checkbox" ${t.enabled ? 'checked' : ''} title="Activar/pausar"><button class="t-del" title="Borrar">🗑️</button>`;
    row.querySelector('.t-label').textContent = taskLabel(t);
    row.querySelector('input').onchange = (e) => { tasks[i].enabled = e.target.checked; saveTasks(); };
    row.querySelector('.t-del').onclick = () => { tasks.splice(i, 1); saveTasks(); renderTasks(); };
    box.appendChild(row);
  });
}
async function saveTasks() { tasks = await K.saveTasks(tasks); }

$('tAction').onchange = () => {
  const a = $('tAction').value;
  const noArg = a === 'clean' || a === 'diag';
  $('tArg').style.display = noArg ? 'none' : '';
  $('tArg').placeholder = { say: 'Ej.: tomar agua 💧', open: 'Ej.: spotify  /  github.com', search: 'Ej.: noticias de hoy', ask: 'Ej.: dame una idea para hoy' }[a] || '';
};

$('tAdd').onclick = async () => {
  const action = $('tAction').value;
  const noArg = action === 'clean' || action === 'diag';
  const arg = $('tArg').value.trim();
  if (!noArg && !arg) { K.say('Escribe qué hacer en la tarea 🙂'); $('tArg').focus(); return; }
  const dv = $('tDays').value;
  const days = dv === 'weekdays' ? [1, 2, 3, 4, 5] : dv === 'weekend' ? [0, 6] : [];
  const t = { id: 'k' + Date.now(), time: $('tTime').value || '09:00', days, once: dv === 'once', action, arg: noArg ? '' : arg, enabled: true };
  tasks.push(t); await saveTasks(); renderTasks();
  $('tArg').value = '';
  K.say('¡Tarea añadida! ⏰');
};

// ---------- cerebro (Ollama) ----------
function fillBrain() {
  $('geminiHint').textContent = 'Ollama corre en tu PC (127.0.0.1:11434). Sin claves, privado.';
  $('geminiModel').value = cfg.ollamaModel || 'qwen3:4b';
  $('brainLang').value = cfg.brainLang || 'es';
  $('brainStyle').value = cfg.brainStyle || 'balanced';
  $('brainLength').value = cfg.brainLength || 'normal';
}
['brainLang', 'brainStyle', 'brainLength'].forEach((id) => {
  const el = document.getElementById(id);
  if (el) el.onchange = async () => { cfg = await K.setConfig({ [id]: el.value }); };
});
async function saveGemini() {
  const patch = { ollamaModel: $('geminiModel').value.trim() || 'qwen3:4b' };
  cfg = await K.setConfig(patch);
  fillBrain();
}
$('bGSave').onclick = async () => { await saveGemini(); $('gStatus').textContent = 'Guardado ✨'; };
$('bGTest').onclick = async () => {
  await saveGemini();
  $('gStatus').textContent = 'Probando…';
  try { const r = await K.testGemini(); $('gStatus').textContent = '✔ ¡Funciona! Ollama respondió: ' + r; }
  catch (e) { $('gStatus').textContent = '✖ ' + (e.message || e).replace(/^Error invoking[^:]*:\s*(Error:\s*)?/, ''); }
};
$('bGList').onclick = async () => {
  // Los modelos se consultan localmente.
  $('bGList').textContent = '…';
  try { const list = await K.listGemini(); $('gmodels').innerHTML = list.map(m => `<option value="${m}">`).join(''); $('bGList').textContent = list.length + ' ✔'; }
  catch (e) { $('bGList').textContent = 'Cargar'; $('gStatus').textContent = '✖ ' + (e.message || e).replace(/^Error invoking[^:]*:\s*(Error:\s*)?/, ''); }
};

// ---------- carpetas y mantenimiento ----------
$('bWatchDir').onclick = async () => { const d = await K.pickWatchDir(); if (d) { cfg.watchDir = d; updateWatchLbl(); } };
$('bUndo').onclick = () => K.undoOrganize();
$('bDiag').onclick = () => K.runMaint('diag');
$('bClean').onclick = () => K.runMaint('clean');
$('bOptimize').onclick = () => K.runMaint('optimize');
$('bDesktop').onclick = () => K.runMaint('desktop');
$('bDocuments').onclick = () => K.runMaint('documents');
$('bOrganizeNow').onclick = () => K.organizeNow();
function updateWatchLbl() { $('watchDirLbl').textContent = 'Carpeta: ' + (cfg.watchDir || 'Descargas'); }
$('voice').onchange = () => { store.set('voice', $('voice').value); speak('¡Hola! Así sueno ahora. Kon kon.'); };
$('rate').onchange = () => { store.set('rate', $('rate').value); speak('Esta es mi nueva velocidad.'); };

// ---------- leer en voz alta (voces de Windows, gratis) ----------
const SCRIPT_LANGS = [
  [/[぀-ヿ]/, 'ja'], [/[가-힯]/, 'ko'], [/[一-鿿]/, 'zh'],
  [/[Ѐ-ӿ]/, 'ru'], [/[؀-ۿ]/, 'ar'], [/[֐-׿]/, 'he'],
  [/[ऀ-ॿ]/, 'hi'], [/[฀-๿]/, 'th'], [/[Ͱ-Ͽ]/, 'el']
];
const WORD_LANGS = {
  es: /\b(el|la|los|las|que|de|y|es|una|por|para|con|está|como|pero|muy)\b/gi,
  en: /\b(the|and|is|are|you|to|of|it|that|this|with|for|have|what)\b/gi,
  pt: /\b(não|você|é|uma|com|para|isso|muito|também|são|está)\b/gi,
  fr: /\b(le|les|des|est|une|et|vous|je|pas|pour|avec|c'est|que)\b/gi,
  de: /\b(der|die|das|und|ist|nicht|ich|du|sie|ein|eine|mit|auf)\b/gi,
  it: /\b(il|che|è|una|per|non|sono|con|della|anche|questo|ciao)\b/gi
};
function detectLang(t) {
  for (const [re, l] of SCRIPT_LANGS) if (re.test(t)) return l;
  let best = 'es', score = 0;
  for (const [l, re] of Object.entries(WORD_LANGS)) { const n = (t.match(re) || []).length; if (n > score) { score = n; best = l; } }
  return best;
}

function cleanForSpeech(t) {
  return t.replace(/```[\s\S]*?```/g, ' (te dejé un código en pantalla) ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#>`|]/g, '')
    .replace(/\s+/g, ' ').trim();
}

// ---------- control de voz con "generación" (corta la voz vieja al enviar algo nuevo) ----------
let curSpeechGen = 0;      // última generación válida conocida
let curAudio = null;       // <audio> de Piper en curso

function hardStopAudio() {
  // Web Speech: a veces queda "pausado"; resume()+cancel() lo corta de forma fiable.
  try { if (speechSynthesis.paused) speechSynthesis.resume(); } catch {}
  try { speechSynthesis.cancel(); } catch {}
  try { setTimeout(() => { try { speechSynthesis.cancel(); } catch {} }, 30); } catch {}   // segundo corte por si quedó un trozo
  if (curAudio) { try { curAudio.pause(); curAudio.src = ''; curAudio.load(); } catch {} curAudio = null; }
  document.body.classList.remove('speaking');
  try { K.setMood('normal'); } catch {}
}
function stopSpeaking() { hardStopAudio(); }

// el proceso principal ordena cortar (nueva petición): sube la generación y silencia YA
K.onStopSpeech((gen) => { if (typeof gen === 'number') curSpeechGen = Math.max(curSpeechGen, gen); hardStopAudio(); });

function speak(raw, gen) {
  if (typeof gen === 'number') { if (gen < curSpeechGen) return; curSpeechGen = gen; }
  const text = cleanForSpeech(raw);
  if (!text) return;
  speechSynthesis.cancel();
  const lang = detectLang(text);
  const voices = speechSynthesis.getVoices();
  const preferred = store.get('voice', '');
  let v = preferred && voices.find((x) => x.name === preferred);
  // la voz elegida solo se usa si coincide con el idioma del texto
  if (v && !v.lang.toLowerCase().startsWith(lang)) v = null;
  v = v || voices.find((x) => x.lang.toLowerCase().startsWith(lang) && /natural|online/i.test(x.name)) ||
      voices.find((x) => x.lang.toLowerCase().startsWith(lang));
  // trocear en frases CORTAS: así, al cancelar, el trozo en curso termina casi al instante (no sigue hablando)
  const parts = text.slice(0, 4000).match(/[^.!?。！？\n]{1,100}[.!?。！？]?/g) || [text];
  const myGen = (typeof gen === 'number') ? gen : curSpeechGen;
  parts.forEach((p, i) => {
    const u = new SpeechSynthesisUtterance(p);
    if (v) u.voice = v;
    u.lang = v ? v.lang : lang;
    u.rate = parseFloat(store.get('rate', '1.05'));
    u.pitch = 1.3;
    // si llegó una petición nueva mientras hablaba, no arrancar chunks viejos
    u.onstart = () => { if (myGen < curSpeechGen) { try { speechSynthesis.cancel(); } catch {} return; } if (i === 0) { document.body.classList.add('speaking'); K.setMood('talk'); } };
    if (i === parts.length - 1) u.onend = u.onerror = () => { document.body.classList.remove('speaking'); K.setMood('normal'); };
    speechSynthesis.speak(u);
  });
}
K.onSpeak((d) => { const text = d && d.text !== undefined ? d.text : d; const gen = d && typeof d.gen === 'number' ? d.gen : undefined; speak(text, gen); });
// reproducir WAV generado por Piper (voz neuronal) — descarta audio de sesiones viejas
K.onPlayWav((d) => {
  const buf = d && d.buf !== undefined ? d.buf : d;
  const gen = d && typeof d.gen === 'number' ? d.gen : curSpeechGen;
  if (gen < curSpeechGen) return;      // audio tardío de una respuesta anterior: descartar
  curSpeechGen = gen;
  try {
    hardStopAudio();
    const url = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
    const a = new Audio(url); curAudio = a;
    document.body.classList.add('speaking'); K.setMood('talk');
    a.onended = a.onerror = () => { URL.revokeObjectURL(url); if (curAudio === a) curAudio = null; document.body.classList.remove('speaking'); K.setMood('normal'); };
    a.play().catch(() => {});
  } catch {}
});
speechSynthesis.getVoices();
speechSynthesis.onvoiceschanged = () => { if (!$('settings').hidden) fillSettings(); };

// ---------- escucha por voz (reconocimiento LOCAL de Windows, gestionado en el proceso principal) ----------
// El botón 🎙️ activa/desactiva la escucha por palabra clave ("Kitsu, ...").
async function toggleMic() {
  cfg = await K.setConfig({ wake: !cfg.wake });
  reflectWake();
}
function reflectWake() {
  const on = !!cfg.wake;
  $('bMic').classList.toggle('on', on);
  $('bMic').title = on ? 'Escuchando — di "Kitsu, ..." (clic para parar)' : 'Escuchar por voz ("Kitsu, ...")';
}

K.onConfig((c) => { cfg = c; reflectWake(); });
(async () => { cfg = await K.getConfig(); reflectWake(); })();

// ---------- armario (ropa) ----------
const WARDROBE = [
  { id: 'gorro', em: '🧢', name: 'Gorro' }, { id: 'corona', em: '👑', name: 'Corona' },
  { id: 'bufanda', em: '🧣', name: 'Bufanda' }, { id: 'mono', em: '🎀', name: 'Moño' },
  { id: 'diadema', em: '🌸', name: 'Diadema' }, { id: 'gafasol', em: '🕶️', name: 'Gafas de sol' }
];
function renderWardrobe() {
  const box = $('wardrobe'); if (!box) return;
  const on = new Set(cfg.accessories || []);
  box.innerHTML = '';
  WARDROBE.forEach((w) => {
    const b = document.createElement('button');
    b.className = on.has(w.id) ? 'on' : '';
    b.innerHTML = `<span class="em">${w.em}</span>${w.name}`;
    b.onclick = async () => {
      const set = new Set(cfg.accessories || []);
      set.has(w.id) ? set.delete(w.id) : set.add(w.id);
      cfg = await K.setConfig({ accessories: [...set] });
      renderWardrobe();
    };
    box.appendChild(b);
  });
}

// ---------- Chat profesional de Kitsu (IA local, tema dorado) ----------
let lastAnswer = '';
let chatStarted = false;
const FACE = '<svg class="kface" viewBox="40 10 120 130" aria-hidden="true"><path d="M60 72 L50 22 Q52 14 60 19 L94 52 Z" fill="#FF9A45"/><path d="M140 72 L150 22 Q148 14 140 19 L106 52 Z" fill="#FF9A45"/><path d="M64 63 L58 32 L84 55 Z" fill="#FFB7AA"/><path d="M136 63 L142 32 L116 55 Z" fill="#FFB7AA"/><path d="M46 94 Q44 50 100 46 Q156 50 154 94 Q158 112 140 122 Q122 132 100 132 Q78 132 60 122 Q42 112 46 94 Z" fill="#FF9A45"/><path d="M48 100 Q68 94 82 110 Q92 122 100 122 Q108 122 118 110 Q132 94 152 100 Q152 116 138 124 Q120 134 100 134 Q80 134 62 124 Q48 116 48 100 Z" fill="#FFF6EC"/><ellipse cx="77" cy="92" rx="9.5" ry="11.5" fill="#3B2A2A"/><ellipse cx="123" cy="92" rx="9.5" ry="11.5" fill="#3B2A2A"/><circle cx="80.5" cy="87.5" r="3.8" fill="#fff"/><circle cx="126.5" cy="87.5" r="3.8" fill="#fff"/><ellipse cx="64" cy="108" rx="8" ry="4.5" fill="#FF8FA6" opacity=".7"/><ellipse cx="136" cy="108" rx="8" ry="4.5" fill="#FF8FA6" opacity=".7"/><ellipse cx="100" cy="105" rx="4.2" ry="3.2" fill="#3B2A2A"/></svg>';
const WELCOME = '<div class="chat-empty"><span class="big">' + FACE + '</span>Soy <b>Kitsu</b>, tu asistente.<br>Escríbeme abajo: una pregunta, una charla o un comando.</div>';

function esc(t) {
  const e = (x) => String(x || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inl = (x) => e(x).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>');
  const lines = String(t || '').split('\n'); const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {   // tabla Markdown
      const row = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(l); i++; const body = [];
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) body.push(row(lines[++i]));
      out.push('<div class="tbl"><table><tr>' + head.map((h) => '<th>' + inl(h) + '</th>').join('') + '</tr>' + body.map((r) => '<tr>' + r.map((c) => '<td>' + inl(c) + '</td>').join('') + '</tr>').join('') + '</table></div>');
      continue;
    }
    const h = /^#{1,4}\s+(.*)/.exec(l); if (h) { out.push('<b class="h">' + inl(h[1]) + '</b>'); continue; }
    const li = /^\s*[-*•]\s+(.*)/.exec(l); if (li) { out.push('• ' + inl(li[1])); continue; }
    out.push(inl(l));
  }
  return out.join('<br>').replace(/<br>(<div class="tbl">)/g, '$1').replace(/(<\/div>)<br>/g, '$1');
}
function focusInput() { setTimeout(() => { try { $('cmd').focus(); } catch {} }, 50); }

function ensureStarted() {
  if (!chatStarted) { $('ansBody').innerHTML = ''; chatStarted = true; }
}
function addMsg(role, text) {
  ensureStarted();
  clearTyping();
  const div = document.createElement('div');
  div.className = 'msg ' + (role === 'me' ? 'me' : 'kitsu');
  div.innerHTML = `<span class="who">${role === 'me' ? 'Tú' : 'Kitsu 🦊'}</span>${esc(text)}`;
  $('ansBody').appendChild(div);
  $('ansBody').scrollTop = $('ansBody').scrollHeight;
  if (role !== 'me') lastAnswer = text || '';
}
function showTyping() {
  ensureStarted();
  if ($('typing')) return;
  const t = document.createElement('div');
  t.className = 'msg typing'; t.id = 'typing';
  t.innerHTML = '<span class="who">Kitsu 🦊</span><span class="dot"></span><span class="dot"></span><span class="dot"></span>';
  $('ansBody').appendChild(t);
  $('ansBody').scrollTop = $('ansBody').scrollHeight;
}
function clearTyping() { const t = $('typing'); if (t) t.remove(); }
function clearChat() { chatStarted = false; $('ansBody').innerHTML = WELCOME; lastAnswer = ''; }

$('ansBody').innerHTML = WELCOME;
$('ansClose').onclick = () => K.hide();
$('ansClear').onclick = clearChat;
$('ansCopy').onclick = () => { if (!lastAnswer) return; navigator.clipboard.writeText(lastAnswer); $('ansCopy').textContent = '✔'; setTimeout(() => $('ansCopy').textContent = '📋', 1200); };

// una respuesta de la IA llega -> burbuja de Kitsu
K.onAnswer((text) => addMsg('kitsu', text));
// mensaje del usuario desde fuera del cuadro (Ctrl+Shift+L, voz, extensión)
if (K.onUserMsg) K.onUserMsg((text) => { addMsg('me', text); showTyping(); });
// chat nuevo (comando "limpia el chat")
if (K.onNewChat) K.onNewChat(() => clearChat());
// al mostrar la ventana: enfocar el cuadro de texto
if (K.onOpenChat) K.onOpenChat(() => focusInput());
// indicador "escribiendo…" mientras piensa
K.onBusy((b) => { document.body.classList.toggle('busy', b); if (b) { if (!$('answer').hidden) showTyping(); } else clearTyping(); });
