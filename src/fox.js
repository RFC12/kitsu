const body = document.body;
const stage = document.getElementById('stage');
const bubble = document.getElementById('bubble');
const bubbleText = document.getElementById('bubble-text');
const hearts = document.getElementById('hearts');

let mode = 'idle';
let mood = 'normal';
let dir = 1;
let focusOn = false;

let accs = [];
let danceWant = false;
const ACC_LIST = ['bufanda', 'mono', 'gorro', 'corona', 'diadema', 'gafasol'];
function render() {
  const keepTrick = [...body.classList].filter((c) => c === 'trick' || c.startsWith('tr-'));
  body.className = '';
  body.classList.add(mode);
  if (mood !== 'normal') body.classList.add(mood);
  if (dir < 0) body.classList.add('left');
  if (focusOn) body.classList.add('focus');
  keepTrick.forEach((c) => body.classList.add(c)); // no cortar una animación en curso
  accs.forEach((a) => body.classList.add('on-' + a)); // accesorios puestos
  if (mode === 'walk' && fast) body.classList.add('fast');
  // reacciona a la música SOLO estando quieto: baila en su sitio (cabeza + cola), nunca al caminar/arrastrar.
  // Así se evita el movimiento antinatural de izquierda-derecha (baile + caminar a la vez).
  if (danceWant && (mode === 'idle' || mode === 'sit')) {
    body.classList.add(focusOn ? 'music-lite' : 'dance');
  }
}
function applyAccessories(list) { accs = (list || []).filter((a) => ACC_LIST.includes(a)); render(); }

let fast = false;
window.kitsu.onState((s) => {
  if (s.mode) mode = s.mode;
  if (s.mood) mood = s.mood;
  if (typeof s.dir === 'number') dir = s.dir;
  if (typeof s.fast === 'boolean') fast = s.fast;
  render();
  if (mood === 'think') showBubble('<span class="dots"><span>•</span><span>•</span><span>•</span></span>', 0, true);
  else if (bubble.dataset.thinking) hideBubble();
});

window.kitsu.onBounce(() => {
  body.classList.add('bounce');
  setTimeout(() => body.classList.remove('bounce'), 520);
});
// inclinación según la velocidad (arrastre/caída) y "aplastón" al aterrizar fuerte
if (window.kitsu.onTilt) window.kitsu.onTilt((d) => { if (stage) stage.style.setProperty('--tilt', (Number(d) || 0) + 'deg'); });
if (window.kitsu.onLand) window.kitsu.onLand(() => { body.classList.remove('land'); void body.offsetWidth; body.classList.add('land'); setTimeout(() => body.classList.remove('land'), 380); });

// ---------- trucos / animaciones especiales ----------
const TRICK_MS = { spin: 700, backflip: 800, roll: 900, jump: 600, dance: 1600, stretch: 1500, yawn: 1600, lookaround: 1800, celebrate: 1500, wink: 700 };
let trickTimer = null;
function doTrick(name) {
  if (body.classList.contains('trick')) return;
  const dur = TRICK_MS[name] || 700;
  body.classList.add('trick', 'tr-' + name);
  if (name === 'celebrate' || name === 'dance') popHearts(4);
  else if (!['yawn', 'stretch', 'lookaround'].includes(name)) popHearts(1);
  clearTimeout(trickTimer);
  trickTimer = setTimeout(() => body.classList.remove('trick', 'tr-' + name), dur);
}
window.kitsu.onTrick(doTrick);
window.kitsu.onIdleAnim(doTrick);

// ---------- modo trabajo: gafas, concentración, reacciones ----------
window.kitsu.onWork((d) => { focusOn = !!d.focus; render(); if (!focusOn) body.classList.remove('typing'); });

// partícula pequeña (chispa/estrella) en una posición dada
function spark(x, y, chars) {
  const s = document.createElement('span');
  s.className = 'spark';
  s.textContent = chars[Math.floor(Math.random() * chars.length)];
  s.style.left = x + 'px'; s.style.top = y + 'px';
  hearts.appendChild(s);
  setTimeout(() => s.remove(), 700);
}
let typeSparkCount = 0;
let typingTimer = null, clickTimer2 = null, mouseTimer = null, mclickTimer = null;
window.kitsu.onActivity((d) => {
  if (!focusOn) return;
  if (d.typing) {
    body.classList.add('typing');
    body.classList.remove('mousing');     // tecleando: guarda el ratón, saca el teclado
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => body.classList.remove('typing'), 500);
    if ((++typeSparkCount) % 2 === 0) spark(70 + Math.random() * 60, 150 + Math.random() * 14, ['✦', '·', '✧', '⌨']); // chispas al teclear
  } else if (d.move || d.click) {
    body.classList.add('mousing');        // usando el ratón: saca el mouse
    clearTimeout(mouseTimer);
    mouseTimer = setTimeout(() => body.classList.remove('mousing'), 1400);
  }
  if (d.click) {
    // clic izquierdo: orejas alerta; clic derecho: mira de reojo
    const ear = d.right && !d.left ? 'rclick' : 'clickpop';
    body.classList.add(ear);
    // botón del mouse que se hunde + patita que presiona
    const btn = d.right && !d.left ? 'mclickR' : 'mclickL';
    if (body.classList.contains('mousing')) body.classList.add(btn, 'mpress');
    // onda al hacer clic
    const ring = document.createElement('span');
    ring.className = 'click-ring';
    ring.style.left = (d.right && !d.left ? 118 : 112) + 'px'; ring.style.top = '176px';
    hearts.appendChild(ring); setTimeout(() => ring.remove(), 500);
    clearTimeout(clickTimer2);
    clickTimer2 = setTimeout(() => body.classList.remove('clickpop', 'rclick'), 340);
    clearTimeout(mclickTimer);
    mclickTimer = setTimeout(() => body.classList.remove('mclickL', 'mclickR', 'mpress'), 200);
  }
});

// ---------- burbuja ----------
let bubbleTimer = null;
let asking = null;   // {id} mientras pide una contraseña: no dejar que nada tape ni oculte el globo
function showBubble(text, ms = 4500, html = false) {
  if (asking) return;                 // hay un campo de contraseña abierto: no lo pises
  clearTimeout(bubbleTimer);
  if (html) { bubbleText.innerHTML = text; bubble.dataset.thinking = '1'; }
  else { bubbleText.textContent = text; delete bubble.dataset.thinking; }
  bubble.classList.add('show');
  if (ms) bubbleTimer = setTimeout(hideBubble, ms);
}
function hideBubble() { if (asking) return; bubble.classList.remove('show'); delete bubble.dataset.thinking; }
window.kitsu.onSay((t) => showBubble(t, Math.min(6500, 1800 + t.length * 45)));
bubble.addEventListener('click', (e) => { if (asking) { e.stopPropagation(); return; } hideBubble(); window.kitsu.click(); });

// ---------- barra para escribir la contraseña de un comprimido protegido ----------
window.kitsu.onAskPassword((d) => {
  asking = { id: d.id };
  setIgnore(false);                   // que el campo reciba clics y teclado
  clearTimeout(bubbleTimer);
  delete bubble.dataset.thinking;
  bubble.classList.add('show', 'asking');
  bubbleText.innerHTML = '';
  const wrap = document.createElement('div'); wrap.className = 'pwd';
  const label = document.createElement('div'); label.className = 'pwd-label';
  label.textContent = d.retry ? '🔑 Clave incorrecta, prueba otra vez:' : '🔒 "' + (d.name || 'archivo') + '" pide contraseña:';
  const row = document.createElement('div'); row.className = 'pwd-row';
  const inp = document.createElement('input'); inp.type = 'password'; inp.className = 'pwd-input'; inp.placeholder = 'Escribe la clave…'; inp.autocomplete = 'off';
  const ok = document.createElement('button'); ok.className = 'pwd-ok'; ok.textContent = 'Abrir';
  row.appendChild(inp); row.appendChild(ok);
  wrap.appendChild(label); wrap.appendChild(row);
  bubbleText.appendChild(wrap);
  const answer = (cancel) => {
    if (!asking) return;
    const id = asking.id, value = inp.value;
    asking = null;
    bubble.classList.remove('asking');
    hideBubble();
    window.kitsu.password(cancel ? { id, cancel: true } : { id, value });
  };
  ok.addEventListener('click', (e) => { e.stopPropagation(); answer(false); });
  inp.addEventListener('click', (e) => e.stopPropagation());
  inp.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); answer(false); }
    else if (e.key === 'Escape') { e.preventDefault(); answer(true); }
  });
  setTimeout(() => { try { inp.focus(); } catch {} }, 60);
});

// ---------- corazones (caricias) ----------
function popHearts(n = 3) {
  for (let i = 0; i < n; i++) {
    const h = document.createElement('span');
    h.className = 'heart';
    h.textContent = ['💗', '💕', '✨', '🧡'][Math.floor(Math.random() * 4)];
    h.style.left = (60 + Math.random() * 60) + 'px';
    h.style.top = (40 + Math.random() * 30) + 'px';
    h.style.animationDelay = (i * 0.15) + 's';
    hearts.appendChild(h);
    setTimeout(() => h.remove(), 1800);
  }
}

// ---------- ratón: clic, arrastrar, acariciar ----------
let down = null;
let dragging = false;
let hoverTimer = null;
let ignoring = false;

function setIgnore(v) {
  if (v === ignoring) return;
  ignoring = v;
  window.kitsu.setIgnore(v);
}

function overFox(el) { return !!(el && (el.closest('#fox') || el.closest('#bubble.show'))); }

// Usamos eventos de PUNTERO con captura: al empezar a arrastrar capturamos el puntero,
// así el "soltar" (pointerup) SIEMPRE llega al zorro aunque su ventana se mueva bajo el cursor.
// Esto evita el bug de quedarse pegado al ratón ("se mueve solo") al soltarlo.
window.addEventListener('pointermove', (e) => {
  if (down && !dragging) {
    if (Math.hypot(e.screenX - down.x, e.screenY - down.y) > 4) {
      dragging = true;
      clearTimeout(hoverTimer);
      try { stage.setPointerCapture(down.id); } catch {}
      window.kitsu.dragStart();
    }
  }
  if (dragging && e.buttons === 0) endDrag();   // red de seguridad: botón ya soltado
  if (!down && !dragging && !asking) setIgnore(!overFox(e.target));   // mientras pide clave, no volver click-through
});

stage.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  down = { x: e.screenX, y: e.screenY, id: e.pointerId, fox: overFox(e.target) };
  dragging = false;
});

function endDrag() {
  if (down) { try { stage.releasePointerCapture(down.id); } catch {} }
  if (dragging) window.kitsu.dragEnd();
  dragging = false;
  down = null;
}

let clickTimer = null;
window.addEventListener('pointerup', (e) => {
  if (e.button !== 0) return;
  if (dragging) { endDrag(); return; }
  if (down && down.fox) {   // fue un clic sobre el zorro (no un arrastre)
    popHearts(1);
    if (clickTimer) { // segundo clic = doble clic: hace un truco en vez de abrir
      clearTimeout(clickTimer); clickTimer = null;
      window.kitsu.dblclick();
    } else {
      clickTimer = setTimeout(() => { clickTimer = null; window.kitsu.click(); }, 240);
    }
  }
  if (down) { try { stage.releasePointerCapture(down.id); } catch {} }
  down = null;
});

// si se pierde la captura o la ventana pierde el foco, cerramos el arrastre por si acaso
stage.addEventListener('pointercancel', () => endDrag());
stage.addEventListener('lostpointercapture', () => { if (dragging) endDrag(); });
window.addEventListener('blur', () => { if (dragging || down) endDrag(); });

stage.addEventListener('contextmenu', (e) => { e.preventDefault(); window.kitsu.menu(); });

// acariciar: dejar el ratón encima ~1 s
stage.addEventListener('mouseenter', () => {
  clearTimeout(hoverTimer);
  hoverTimer = setTimeout(() => {
    if (dragging) return;
    window.kitsu.pet();
    const prev = mood;
    if (prev === 'normal') { mood = 'happy'; render(); }
    popHearts(3);
    setTimeout(() => { if (mood === 'happy' && prev === 'normal') { mood = 'normal'; render(); } }, 1600);
  }, 1000);
});
stage.addEventListener('mouseleave', () => clearTimeout(hoverTimer));

// arrastrar archivos sobre el zorro: realce y boca abierta
window.addEventListener('dragover', (e) => { e.preventDefault(); body.classList.add('dropready'); showBubble('¡Suéltalo aquí! 📥', 0); });
window.addEventListener('dragleave', (e) => { if (e.relatedTarget === null) { body.classList.remove('dropready'); hideBubble(); } });
window.addEventListener('drop', () => { body.classList.remove('dropready'); hideBubble(); popHearts(3); });

// frases espontáneas de vez en cuando
const frases = [
  'kon kon~ 🦊', '¿Te ayudo con algo? ✨', '¡Estoy aquí si me necesitas!', 'Hmm… 🍂', '¡Ánimo! 💪', '¿Una pausita? ☕',
  '¿Sabías que puedo ordenar tus descargas? 🗂️', 'Suéltame un PDF y te lo resumo 📖', 'Escribe "modo trabajo" y me concentro contigo 🤓',
  '¿Programamos un recordatorio? ⏰', 'Hoy será un buen día ✨', 'Recuerda tomar agua 💧'
];
setInterval(() => {
  if (mode === 'sleep' || mood !== 'normal' || bubble.classList.contains('show')) return;
  if (Math.random() < 0.35) showBubble(frases[Math.floor(Math.random() * frases.length)]);
}, 4 * 60 * 1000);

render();

// ---------- baile con la música (audio del sistema) ----------
let notesTimer = null;
function floatNote() {
  const n = document.createElement('span');
  n.className = 'heart';
  n.textContent = ['🎵', '🎶', '✨', '🎧'][Math.floor(Math.random() * 4)];
  n.style.left = (50 + Math.random() * 80) + 'px';
  n.style.top = (30 + Math.random() * 30) + 'px';
  hearts.appendChild(n);
  setTimeout(() => n.remove(), 1800);
}
window.kitsu.onMusic((d) => {
  danceWant = !!d.on;
  render();
  if (danceWant && !notesTimer) notesTimer = setInterval(() => { if (body.classList.contains('dance') || body.classList.contains('music-lite')) floatNote(); }, 1000);
  if (!danceWant && notesTimer) { clearInterval(notesTimer); notesTimer = null; }
});
// El nivel del audio NO toca la animación (el baile es de tempo fijo y suave, sin reinicios).
if (window.kitsu.onMusicLevel) window.kitsu.onMusicLevel(() => {});

// accesorios del armario (ropa)
if (window.kitsu.onConfig) window.kitsu.onConfig((c) => applyAccessories(c.accessories));
if (window.kitsu.getConfig) window.kitsu.getConfig().then((c) => applyAccessories(c.accessories)).catch(() => {});
