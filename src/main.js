// Kitsu — zorrito kawaii de escritorio con IA local (Ollama). Privado, sin claves ni API de pago.
const {
  app, BaseWindow, BrowserWindow, WebContentsView, ipcMain, screen, Tray, Menu,
  nativeImage, shell, dialog, globalShortcut, clipboard, Notification, safeStorage
} = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');

// Tope de PowerShell en segundo plano. Las funciones de fondo de Kitsu (app activa, modo gaming, disco…)
// lanzan 'powershell.exe' cada pocos segundos; si el equipo va cargado y tardan más que el intervalo,
// se amontonaban decenas de procesos y bloqueaban a todo PowerShell del sistema. Ahora: máximo 3 a la vez;
// si están ocupados, la consulta de fondo se salta. Las acciones que pide el usuario (Reparar, Tron) usan
// la ruta completa de PowerShell y no pasan por este tope.
(function gateBackgroundPowerShell() {
  const cp = require('child_process');
  const EventEmitter = require('events');
  const real = cp.execFile;
  const MAX = 3;
  let live = 0;
  cp.execFile = function (file, args, opts, cb) {
    if (!(typeof file === 'string' && /^powershell(\.exe)?$/i.test(file))) return real.apply(this, arguments);
    if (typeof args === 'function') { cb = args; args = []; opts = {}; } else if (typeof opts === 'function') { cb = opts; opts = {}; }
    if (live >= MAX) {
      const fake = new EventEmitter();
      fake.pid = 0; fake.kill = () => false;
      fake.stdout = new EventEmitter(); fake.stderr = new EventEmitter(); fake.stdin = { write() {}, end() {} };
      const e = new Error('PowerShell ocupado: consulta de fondo omitida'); e.code = 'EBUSY';
      setImmediate(() => { if (typeof cb === 'function') cb(e, '', ''); });
      return fake;
    }
    live++;
    let released = false;
    const release = () => { if (!released) { released = true; live--; } };
    const child = real.call(this, file, args || [], opts || {}, cb);
    child.on('exit', release); child.on('error', release);
    return child;
  };
})();

const { execFile } = require('child_process');

// Que Google y ChatGPT vean un Chrome normal (sin "Electron" en el user agent)
app.userAgentFallback = app.userAgentFallback
  .replace(/\sElectron\/\S+/i, '')
  .replace(/\s(kitsu|kitsu-zorrito)\/\S+/i, '');

// Prueba de humo del modo Proyecto (KITSU_SMOKE=project): datos aparte, no choca con tu Kitsu abierto.
if (process.env.KITSU_SMOKE) app.setPath('userData', path.join(require('os').tmpdir(), 'kitsu-smoke'));
if (!process.env.KITSU_SMOKE && !app.requestSingleInstanceLock()) app.quit();

const ASSETS = path.join(__dirname, '..', 'assets');
const PORT = 47321;
const FOX_W = 220, FOX_H = 340;   // alto con MÁS espacio arriba para la burbuja (cómic)
const BAR_H = 56;
const SMALL = { w: 430, h: 660 };
const BIG = { w: 980, h: 780 };

let foxWin = null, dockWin = null, barView = null, tray = null, trWin = null, rpWin = null, tlWin = null, tronWin = null;
let expanded = false, settingsOpen = false;

// ---------- Configuración ----------
const DEFAULTS = {
  walk: false,
  autostart: false,
  readAloud: true,       // leer respuestas con la voz de Windows (gratis)
  bubble: true,          // mostrar un resumen en la burbuja del zorro
  follow: true,          // la ventana de Kitsu sigue al zorro
  greet: true,           // saludos según la hora del día
  nudge: true,           // avisar si llevas mucho rato trabajando
  nudgeMin: 50,          // cada cuántos minutos de trabajo seguido avisa
  aware: false,          // comentar según la aplicación en la que estés (solo Windows)
  userName: '',          // tu nombre, para que te salude
  workMode: false,       // modo trabajo: gafas + concentración al teclear (solo Windows)
  idleSecs: 30,          // segundos sin actividad para dar por terminada la tanda
  // v4
  tasks: [],             // tareas programadas
  watch: false,          // vigilar carpeta de descargas
  watchDir: '',          // carpeta a vigilar ('' = Descargas)
  organize: false,       // (compat) ordenar por tipo — ahora manda 'orgMode'
  orgMode: 'suave',      // nivel de orden automático: 'suave' (no mueve nada solo) | 'medio' (ordena archivos) | 'agresivo' (ordena + agrupa carpetas)
  subByFormat: true,     // subcarpetas por formato dentro de cada categoría (Documentos/PDF, Documentos/Excel…)
  watchDocuments: true,  // vigilar y ordenar también la carpeta Documentos (no solo Descargas)
  recentFolder: true,    // crear "⭐ Recientes" con accesos a los últimos archivos (el último primero)
  groupFamilies: true,   // juntar en una carpeta los nombres repetidos (Kitsu-v4.x, actualizacion-vNN-…, copia (1)/(2)…)
  familyMin: 3,          // cuántos elementos con el mismo nombre base hacen falta para crear la carpeta
  autoExtract: true,     // extraer comprimidos en su propia carpeta
  announceDownloads: true, // avisar cuando termina CUALQUIER descarga (no solo .rar)
  dedupe: true,          // mandar archivos repetidos a la papelera al ordenar
  trashArchive: true,    // tras extraer un comprimido, mandarlo a la papelera
  autoOptimize: false,   // optimizar RAM/DNS cada cierto tiempo (seguro)
  optimizeMin: 60,       // cada cuántos minutos (si autoOptimize)
  deskPreset: 'equilibrado', // distribución del organizador del escritorio
  deskGroups: true,      // mostrar los grupos de Kitsu en el escritorio
  deskEmbed: true,       // anclar los grupos al escritorio (detrás de las apps, estilo Fences)
  autoApps: true,        // detectar apps recién instaladas y colocarlas en su grupo automáticamente
  deskAI: true,          // clasificación dinámica con Ollama para apps que las reglas no reconocen
  autoCloseDup: false,   // cerrar ventanas de navegador repetidas automáticamente (opt-in, con guardia de audio)
  closeDupMin: 5,        // cada cuántos minutos revisa duplicados (si autoCloseDup)
  notify: true,          // notificaciones de Windows
  // v4.1 cerebro
  geminiKey: '',         // clave de la API de Gemini (se guarda cifrada)
  geminiModel: 'gemini-2.5-flash',
  ollamaModel: 'qwen3:4b',
  lowResource: false,    // ahorro: descarga Ollama en cuanto responde (no pisa juegos/tareas)
  ollamaKeepAlive: '5m', // cuánto deja el modelo cargado tras usarlo (antes 30m)
  ollamaThreads: 0,      // 0 = automático; >0 limita núcleos de CPU que usa Ollama
  ollamaNumCtx: 0,       // 0 = por defecto; el optimizador lo baja en PC con poca RAM
  autoResource: true,    // ajustar Ollama/Kitsu automáticamente según la RAM del PC
  translateLang: 'Español', // último idioma usado en el traductor
  // Modo Proyecto (IA de programación local)
  projModel: '',          // modelo principal del agente ('' = el de Kitsu)
  projReviewer: '',       // segundo modelo opcional que revisa el diff
  projThink: false,       // razonar más (más lento)
  projMaxSteps: 40,       // pasos máximos por tarea
  projCtx: 'auto',        // contexto: 'auto' según tu memoria, o un número
  projAlternate: 'auto',  // ejecutar principal y revisor por turnos ('auto' si falta memoria)
  projWeb: true,          // el agente puede buscar guías y documentación en internet
  setupSeenVersion: '',
  pcAccess: true,         // los asistentes pueden consultar tu PC (lectura libre; cambios con permiso)
  ghCloneDir: '',         // dónde clonar repos de GitHub ('' = Documentos\\GitHub)   // última versión en la que se mostró el asistente de instalación
  freeOnQuit: true,      // al cerrar Kitsu, liberar la GPU (whisper + modelo de Ollama)
  whisperModel: 'small', // modelo de transcripción de ARCHIVOS (tiny/base/small/medium/large)
  whisperLiveModel: 'medium', // modelo para EN VIVO: 'medium' = máxima precisión (tu GPU lo mueve en ~0.2s). 'small'/'base' si el PC es flojo
  whisperLang: 'auto',   // idioma de transcripción (auto = detecta solo: ES, EN, etc.)
  whisperPython: '',     // ruta al python del entorno (vacío = autodetectar ~/kitsu-tools)
  autoUpdate: true,      // buscar e instalar actualizaciones desde GitHub (solo versión instalada)
  brain: true,           // cerebro local (Ollama): el chat de Kitsu SIEMPRE lo usa
  brainLang: 'es',       // idioma de respuesta: es | en | auto
  lang: '',              // idioma de Kitsu y del asistente (vacío = el de tu Windows)
  foxClick: 'chat',      // clic en el zorro: chat | launcher | none
  brainStyle: 'balanced',// preciso | balanced | creative
  brainLength: 'normal', // short | normal | long
  accessories: [],       // ropa puesta: bufanda, mono, gorro, corona, diadema, gafasol
  voiceEngine: 'auto',   // auto | windows | piper
  piperVoice: '',        // ruta del modelo .onnx de Piper (opcional)
  wake: false,           // escucha por palabra clave (Kitsu / Ki / hijo)
  jarvis: false,         // modo Jarvis: escucha continua + voz + confirmaciones en español
  musicReact: true,      // bailar cuando detecta audio del sistema (salida)
  noiseReact: false,     // reaccionar también al nivel del micrófono (sin grabar)
  gaming: true           // modo gaming automático: libera la GPU al jugar a pantalla completa
};
let config = { ...DEFAULTS };
const cfgPath = () => path.join(app.getPath('userData'), 'config.json');
function loadConfig() {
  try {
    const raw = JSON.parse(fs.readFileSync(cfgPath(), 'utf8'));
    if (raw.geminiKeyEnc && safeStorage.isEncryptionAvailable()) {
      try { raw.geminiKey = safeStorage.decryptString(Buffer.from(raw.geminiKeyEnc, 'base64')); } catch { raw.geminiKey = ''; }
    }
    delete raw.geminiKeyEnc;
    config = { ...DEFAULTS, ...raw };
  } catch { config = { ...DEFAULTS }; }
  // Al actualizar a esta versión: dejar a Kitsu quieto (no pasear) una sola vez.
  if (config.calmV !== 1) { config.walk = false; config.calmV = 1; try { saveConfig(); } catch {} }
  // Migración: forzar modelo de transcripción en vivo a 'medium' (más preciso) una sola vez,
  // porque una config vieja pudo quedar fijada en 'small'/'base'. El usuario puede cambiarlo luego.
  if (config.liveModelV !== 2) { config.whisperLiveModel = 'medium'; config.liveModelV = 2; try { saveConfig(); } catch {} }
}
function saveConfig() {
  const out = { ...config };
  if (out.geminiKey && safeStorage.isEncryptionAvailable()) {
    out.geminiKeyEnc = safeStorage.encryptString(out.geminiKey).toString('base64');
    delete out.geminiKey;
  }
  fs.mkdirSync(path.dirname(cfgPath()), { recursive: true });
  fs.writeFileSync(cfgPath(), JSON.stringify(out, null, 2));
}
// Config que SÍ puede ver la ventana (nunca la clave)
function pubConfig() {
  const { geminiKey, ...rest } = config;
  return { ...rest, hasGemini: !!geminiKey, geminiHint: geminiKey ? geminiKey.slice(0, 4) + '…' + geminiKey.slice(-4) : '' };
}

// ---------- Movimiento del zorro ----------
const fox = { x: 0, y: 0, vy: 0, dir: 1, mode: 'idle', mood: 'normal', dragOffset: null, nextChange: 0, lastInteraction: Date.now(), lastX: null, lastY: null, play: false, nextTrick: 0 };

const workAreaAt = (x, y) => screen.getDisplayNearestPoint({ x: Math.round(x + FOX_W / 2), y: Math.round(y + FOX_H / 2) }).workArea;
const groundY = (area) => area.y + area.height - FOX_H + 18;
const sendFox = (ch, data) => { if (foxWin && !foxWin.isDestroyed()) foxWin.webContents.send(ch, data); };
const sendBar = (ch, data) => { if (barView && !barView.webContents.isDestroyed()) barView.webContents.send(ch, data); };
const dockOpen = () => dockWin && !dockWin.isDestroyed() && dockWin.isVisible();

let lastTilt = 0, lastTiltAt = 0;
function sendTilt(deg) {
  const d = Math.round(deg), now = Date.now();
  if (Math.abs(d - lastTilt) < 2 && !(d === 0 && lastTilt !== 0)) return;
  if (now - lastTiltAt < 30 && d !== 0) return;
  lastTilt = d; lastTiltAt = now; sendFox('fox:tilt', d);
}
function pushState() { sendFox('fox:state', { mode: fox.mode, dir: fox.dir, mood: fox.mood }); }
function setMode(m) { if (fox.mode !== m) { fox.mode = m; pushState(); } }
function setMood(m) { if (fox.mood !== m) { fox.mood = m; pushState(); } }

let lastTick = 0;
function tick() {
  if (!foxWin || foxWin.isDestroyed()) return;
  const now = Date.now();
  // delta-time: la velocidad es la MISMA en cualquier monitor (60/120/144 Hz) y no se "traba"
  const dt = lastTick ? now - lastTick : 16; lastTick = now;
  const k = Math.max(0.2, Math.min(3, dt / 16));   // 1.0 = 60 fps; se adapta si el equipo va más lento/rápido

  if (fox.mode === 'drag' && fox.dragOffset) {
    // arrastre con "muelle": sigue al cursor con un pelín de retraso y se inclina según la velocidad
    const p = screen.getCursorScreenPoint();
    const tx = p.x - fox.dragOffset.x, ty = p.y - fox.dragOffset.y;
    const a = Math.min(1, 0.5 * k);
    const px = fox.x, py = fox.y;
    fox.x += (tx - fox.x) * a; fox.y += (ty - fox.y) * a;
    // velocidad suavizada (para el lanzamiento al soltar)
    fox.vx = (fox.vx || 0) * 0.6 + ((fox.x - px) / k) * 0.4;
    fox.vy = (fox.vy || 0) * 0.6 + ((fox.y - py) / k) * 0.4;
    sendTilt(Math.max(-28, Math.min(28, fox.vx * 1.6)));
  } else if (fox.mode === 'fall') {
    // caída con inercia horizontal, rozamiento del aire y rebote al aterrizar
    const area = workAreaAt(fox.x, fox.y);
    fox.vy = Math.min(fox.vy + 1.25 * k, 30); fox.y += fox.vy * k;
    fox.vx = (fox.vx || 0) * Math.pow(0.985, k); fox.x += fox.vx * k;
    const minX = area.x - 30, maxX = area.x + area.width - FOX_W + 30;
    if (fox.x < minX || fox.x > maxX) { fox.x = Math.max(minX, Math.min(maxX, fox.x)); fox.vx = -fox.vx * 0.5; }
    sendTilt(Math.max(-22, Math.min(22, fox.vx * 1.4)));
    if (fox.y >= groundY(area)) {
      fox.y = groundY(area);
      if (fox.vy > 9) { fox.vy = -fox.vy * 0.32; fox.vx *= 0.6; sendFox('fox:land', { hard: true }); }   // pequeño rebote
      else { fox.vy = 0; fox.vx = 0; sendTilt(0); setMode('idle'); sendFox('fox:bounce'); fox.nextChange = now + 1500; }
    }
  } else if (fox.mode === 'settle') {
    // soltado en el aire sin modo paseo: se queda ahí, pero amortigua el impulso en vez de frenar en seco
    fox.vx = (fox.vx || 0) * Math.pow(0.82, k); fox.vy = (fox.vy || 0) * Math.pow(0.82, k);
    fox.x += fox.vx * k; fox.y += fox.vy * k;
    const area = workAreaAt(fox.x, fox.y);
    fox.x = Math.max(area.x - 30, Math.min(area.x + area.width - FOX_W + 30, fox.x));
    fox.y = Math.max(area.y - 20, Math.min(groundY(area), fox.y));
    sendTilt(Math.max(-18, Math.min(18, fox.vx * 1.4)));
    if (Math.hypot(fox.vx, fox.vy) < 0.3) { fox.vx = fox.vy = 0; sendTilt(0); setMode('idle'); }
  } else if (fox.play && !dockOpen()) {
    // modo juego: perseguir el cursor por todo el escritorio
    const p = screen.getCursorScreenPoint();
    const tx = p.x - FOX_W / 2, ty = p.y - FOX_H / 2;
    const dx = tx - fox.x, dy = ty - fox.y, d = Math.hypot(dx, dy);
    if (d > 40) {
      fox.dir = dx >= 0 ? 1 : -1;
      const sp = Math.min(9, d / 12);
      fox.x += dx / d * sp * k; fox.y += dy / d * sp * k;
      if (fox.mode !== 'walk') { fox.mode = 'walk'; pushState(); }
    } else if (fox.mode !== 'happy-jump') {
      setMode('idle'); setMood('happy');
      if (Date.now() > fox.nextTrick) { sendFox('fox:trick', 'jump'); fox.nextTrick = Date.now() + 1500; }
    }
  } else if (config.workMode && !dockOpen()) {
    // en modo trabajo se queda en su sitio (concentrado); las gafas/animaciones las pinta el renderer
    const area = workAreaAt(fox.x, fox.y);
    if (fox.y < groundY(area) - 2) { fox.vy = 0; setMode('fall'); }
    else if (fox.mode === 'walk') setMode('idle');
  } else if ((musicOn || now - lastMusicOnAt < 3000) && !dockOpen()) {
    // suena música (o acaba de sonar): se queda FIJO en su sitio a bailar; nada de caminar.
    // La "gracia" de 3 s evita que se vaya a pasear en los silencios entre canciones o al salir del modo trabajo.
    const area = workAreaAt(fox.x, fox.y);
    if (fox.y < groundY(area) - 2) { fox.vy = 0; setMode('fall'); }
    else if (fox.mode === 'walk') setMode('idle');
  } else if (dockOpen() || fox.mood === 'think' || fox.mood === 'talk') {
    if (fox.mode === 'walk' || fox.mode === 'sleep') setMode('sit');
  } else if (config.walk) {
    // trucos espontáneos mientras pasea
    if (now > fox.nextTrick && (fox.mode === 'idle' || fox.mode === 'walk') && Math.random() < 0.5) {
      sendFox('fox:trick', ['spin', 'jump', 'roll', 'backflip', 'wink'][Math.floor(Math.random() * 5)]);
      fox.nextTrick = now + 25000 + Math.random() * 40000;
    }
    const area = workAreaAt(fox.x, fox.y);
    if (fox.y < groundY(area) - 2) { fox.vy = 0; setMode('fall'); }
    if (now > fox.nextChange) {
      if (now - fox.lastInteraction > 3 * 60 * 1000) { setMode('sleep'); fox.nextChange = now + 20000; }
      else {
        const r = Math.random();
        if (r < 0.55) {
          fox.dir = Math.random() < 0.5 ? -1 : 1;
          fox.speed = 1.3 + Math.random() * 1.9;        // paso variable: paseo tranquilo o trotecito
          fox.mode = 'walk'; sendFox('fox:state', { mode: 'walk', dir: fox.dir, mood: fox.mood, fast: fox.speed > 2.4 });
          fox.nextChange = now + 2200 + Math.random() * 6500;
        } else if (r < 0.78) { setMode('idle'); fox.nextChange = now + 1500 + Math.random() * 3500; }
        else if (r < 0.9) { setMode('sit'); fox.nextChange = now + 2500 + Math.random() * 5000; }
        else { setMode('idle'); sendFox('fox:trick', Math.random() < 0.5 ? 'lookaround' : 'wink'); fox.nextChange = now + 2500 + Math.random() * 3000; }
      }
    }
    if (fox.mode === 'walk') {
      // aceleración/desaceleración suave (ajustada a dt) para que no arranque ni frene de golpe
      const target = fox.speed || 2.0;
      fox.curSpeed = (fox.curSpeed || 0) + (target - (fox.curSpeed || 0)) * Math.min(1, 0.12 * k);
      fox.x += fox.dir * fox.curSpeed * k;
      const minX = area.x - 30, maxX = area.x + area.width - FOX_W + 30;
      // cerca del borde frena antes de darse la vuelta (no "rebota" contra la pared)
      const edge = fox.dir > 0 ? maxX - fox.x : fox.x - minX;
      if (edge < 60) fox.speed = Math.max(0.6, Math.min(fox.speed || 2, edge / 25));
      if (fox.x < minX || fox.x > maxX) { fox.x = Math.max(minX, Math.min(maxX, fox.x)); fox.dir *= -1; fox.curSpeed = 0.3; fox.speed = 1.3 + Math.random() * 1.2; sendFox('fox:state', { mode: 'walk', dir: fox.dir, mood: fox.mood }); }
    } else if (fox.curSpeed > 0.05 && fox.mode !== 'drag' && fox.mode !== 'fall') {
      // deja de caminar deslizando un poquito en vez de pararse de golpe
      fox.curSpeed *= Math.pow(0.8, k); fox.x += fox.dir * fox.curSpeed * k;
    } else { fox.curSpeed = 0; }
  } else if (fox.mode === 'walk') setMode('idle');

  const nx = Math.round(fox.x), ny = Math.round(fox.y);
  if (nx !== fox.lastX || ny !== fox.lastY) {
    fox.lastX = nx; fox.lastY = ny;
    foxWin.setBounds({ x: nx, y: ny, width: FOX_W, height: FOX_H });
    if (dockOpen() && config.follow && !expanded) placeDock();
  }
}

// ---------- Ventana del zorro ----------
function createFoxWindow() {
  const area = screen.getPrimaryDisplay().workArea;
  fox.x = area.x + area.width - FOX_W - 120; fox.y = groundY(area);
  foxWin = new BrowserWindow({
    width: FOX_W, height: FOX_H, x: Math.round(fox.x), y: Math.round(fox.y),
    transparent: true, frame: false, resizable: false, hasShadow: false,
    alwaysOnTop: true, skipTaskbar: true, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  foxWin.setAlwaysOnTop(true, 'screen-saver');
  foxWin.setVisibleOnAllWorkspaces(true);
  foxWin.loadFile(path.join(__dirname, 'fox.html'));
  foxWin.once('ready-to-show', () => {
    foxWin.showInactive(); pushState();
    setTimeout(() => sendFox('fox:say', '¡Hola! Haz clic en mí 🦊'), 800);
  });
}

// ---------- Ventana de Kitsu: UNA sola vista (su chat dorado, IA local Ollama) ----------
function createDock() {
  dockWin = new BaseWindow({
    width: SMALL.w, height: SMALL.h, show: false, frame: false, resizable: true,
    minWidth: 360, minHeight: 420, alwaysOnTop: true, skipTaskbar: false,
    title: 'Kitsu', icon: path.join(ASSETS, 'icon.png'), backgroundColor: '#1C1710'
  });
  dockWin.setAlwaysOnTop(true, 'floating');

  barView = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false } });
  barView.setBackgroundColor('#1C1710');
  barView.webContents.loadFile(path.join(__dirname, 'dock.html'));

  dockWin.contentView.addChildView(barView);
  dockWin.on('resize', layoutDock);
  dockWin.on('close', (e) => { if (!app.isQuitting) { e.preventDefault(); hideDock(); } });
  layoutDock();
}

function layoutDock() {
  if (!dockWin || dockWin.isDestroyed()) return;
  const [w, h] = dockWin.getContentSize();
  barView.setBounds({ x: 0, y: 0, width: w, height: h });   // el chat ocupa TODA la ventana
}

function placeDock() {
  const area = workAreaAt(fox.x, fox.y);
  const [W, H] = dockWin.getSize();
  const foxCenter = fox.x + FOX_W / 2;
  let x = foxCenter > area.x + area.width / 2 ? fox.x - W + 30 : fox.x + FOX_W - 30;
  let y = fox.y + FOX_H - H - 10;
  x = Math.max(area.x + 6, Math.min(area.x + area.width - W - 6, x));
  y = Math.max(area.y + 6, Math.min(area.y + area.height - H - 6, y));
  dockWin.setPosition(Math.round(x), Math.round(y));
}

function showDock() {
  if (!dockWin || dockWin.isDestroyed()) createDock();
  if (!expanded && config.follow) placeDock();
  dockWin.show(); dockWin.focus();
  sendBar('bar:open-chat');   // enfoca el cuadro de texto del chat
  if (fox.mode === 'walk' || fox.mode === 'sleep') setMode('sit');
  fox.lastInteraction = Date.now();
}
function hideDock() { if (dockWin && !dockWin.isDestroyed()) dockWin.hide(); fox.nextChange = Date.now() + 2000; }
function toggleDock() { dockOpen() ? hideDock() : showDock(); }

function setExpanded(v) {
  expanded = v;
  const area = workAreaAt(fox.x, fox.y);
  const s = v ? BIG : SMALL;
  const w = Math.min(s.w, area.width - 20), h = Math.min(s.h, area.height - 20);
  dockWin.setSize(w, h);
  if (v) dockWin.setPosition(Math.round(area.x + (area.width - w) / 2), Math.round(area.y + (area.height - h) / 2));
  else placeDock();
  sendBar('bar:expanded', v);
}

// Preguntar a Kitsu (IA local Ollama) y mostrarlo en SU chat. Reemplaza a ChatGPT.
function askKitsu(text) {
  const t = (text || '').trim();
  if (!t) return;
  cancelSpeech();               // nueva petición: corta la voz anterior YA
  showDock();
  if (settingsOpen) { settingsOpen = false; sendBar('bar:settings', false); }
  sendBar('bar:user-msg', t.slice(0, 4000));   // pinta la burbuja del usuario
  setMood('think');
  sendBar('bar:busy', true);
  brain.handle(t).catch(() => {}).finally(() => sendBar('bar:busy', false));
}

// Ubicación aproximada por IP (para dar consejos según dónde estás)
let geo = null;
async function fetchGeo() {
  try {
    const r = await fetch('http://ip-api.com/json/?fields=status,city,regionName,country,lat,lon&lang=es');
    const j = await r.json();
    if (j && j.status === 'success' && j.city) geo = j;
  } catch {}
}
function geoString() { return geo ? `${geo.city}, ${geo.regionName}, ${geo.country} (lat ${geo.lat}, lon ${geo.lon})` : ''; }

// ---- Clima (Open-Meteo, sin clave) usando tu ubicación aproximada ----
const WMO = { 0: 'despejado ☀️', 1: 'mayormente despejado 🌤️', 2: 'parcialmente nublado ⛅', 3: 'nublado ☁️', 45: 'con niebla 🌫️', 48: 'con niebla 🌫️', 51: 'llovizna ligera 🌦️', 53: 'llovizna 🌦️', 55: 'llovizna fuerte 🌧️', 61: 'lluvia ligera 🌧️', 63: 'lluvia 🌧️', 65: 'lluvia fuerte 🌧️', 71: 'nieve ligera 🌨️', 73: 'nieve 🌨️', 75: 'nieve fuerte ❄️', 80: 'chubascos 🌦️', 81: 'chubascos 🌧️', 82: 'chubascos fuertes ⛈️', 95: 'tormenta ⛈️', 96: 'tormenta con granizo ⛈️', 99: 'tormenta con granizo ⛈️' };
async function weather(cb) {
  if (!geo || geo.lat == null) { cb(null); return; }
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto`;
    const r = await fetch(u); const j = await r.json();
    const c = j && j.current; if (!c) { cb(null); return; }
    cb({ temp: Math.round(c.temperature_2m), feels: Math.round(c.apparent_temperature), hum: c.relative_humidity_2m, wind: Math.round(c.wind_speed_10m), desc: WMO[c.weather_code] || '' });
  } catch { cb(null); }
}

// Reproducir en YouTube el PRIMER resultado (sin que el usuario elija)
async function playYouTube(query) {
  const q = encodeURIComponent(query);
  try {
    const res = await fetch('https://www.youtube.com/results?search_query=' + q, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Accept-Language': 'es' }
    });
    const html = await res.text();
    const m = html.match(/"videoId":"([\w-]{11})"/);
    if (m) { shell.openExternal('https://www.youtube.com/watch?v=' + m[1]); return true; }
  } catch {}
  shell.openExternal('https://www.youtube.com/results?search_query=' + q); // respaldo: lista
  return false;
}

function setPlay(v) {
  fox.play = v;
  if (v) { if (dockOpen()) hideDock(); setMood('happy'); }
  else { fox.vy = 0; setMode('fall'); setMood('normal'); }
  if (tray) tray.setContextMenu(buildMenu());
}

function setWorkMode(v) {
  config.workMode = v;
  saveConfig();
  if (v) {
    fox.play = false;
    work.lastActive = Date.now(); workFocus = false; workIdleStage = 0;
    startSensor();
    sendFox('fox:say', process.platform === 'win32'
      ? '¡Modo trabajo! 🤓 Me concentro contigo cuando teclees.'
      : 'El modo trabajo con detección de teclado es solo para Windows 😿');
  } else {
    stopSensor();
    workFocus = false;
    sendFox('fox:work', { focus: false });
  }
  broadcastConfig();
}

// ---------- Vida propia: saludos, descanso, conciencia de la app ----------
const greetState = { lastSlot: '', greetedToday: '' };
function daySlot(h) { return h < 6 ? 'madrugada' : h < 12 ? 'mañana' : h < 19 ? 'tarde' : 'noche'; }
function nameBit() { return config.userName ? ', ' + config.userName : ''; }

function greetingFor(slot) {
  const n = nameBit();
  return ({
    'madrugada': `Es tardísimo${n}… ¿no deberías descansar? 🌙`,
    'mañana': `¡Buenos días${n}! ☀️ ¿Qué hacemos hoy?`,
    'tarde': `¡Buenas tardes${n}! 🍂 Aquí sigo contigo.`,
    'noche': `¡Buenas noches${n}! 🌙 ¿Terminamos algo juntos?`
  })[slot];
}

const work = { start: Date.now(), lastActive: Date.now(), lastNudge: 0, awayNoted: false };

function lifeTick() {
  if (!foxWin || foxWin.isDestroyed()) return;
  const now = new Date();
  const h = now.getHours();
  const todayKey = now.toDateString();

  // Saludo al cambiar de franja horaria (una vez por franja y día)
  if (config.greet) {
    const slot = daySlot(h);
    const key = todayKey + slot;
    if (greetState.lastSlot !== key && foxWin.isVisible()) {
      // no interrumpir si está durmiendo o chateando
      if (fox.mode !== 'sleep' && !dockOpen()) { sendFox('fox:say', greetingFor(slot)); }
      greetState.lastSlot = key;
    }
  }

  // Aviso de descanso tras mucho trabajo seguido
  if (config.nudge) {
    const idle = Date.now() - work.lastActive;
    if (idle > 5 * 60 * 1000) { work.start = Date.now(); work.lastNudge = 0; } // volviste tras una pausa: reinicia
    const worked = Date.now() - work.start;
    if (worked > config.nudgeMin * 60 * 1000 && Date.now() - work.lastNudge > config.nudgeMin * 60 * 1000) {
      const mins = Math.round(worked / 60000);
      sendFox('fox:say', `Llevas ${mins} min seguidos${nameBit()}. ¡Estira las patitas y toma agua! 🧡`);
      work.lastNudge = Date.now();
    }
  }
}

// Conciencia de la app activa (solo Windows, opt-in). Lee el título de la ventana en primer plano.
let lastApp = '';
const APP_COMMENTS = {
  'chrome': '¿Navegando? 🌐 dime si quieres que busque algo.',
  'brave': '¡Brave! 🦁 avísame si necesitas una mano.',
  'firefox': '¿Explorando la web? 🔎',
  'code': '¡A programar! 💻 pídeme ayuda con el código cuando quieras.',
  'devenv': '¡Visual Studio! 💻 aquí estoy si te atascas.',
  'winword': '¿Escribiendo? ✍️ puedo ayudarte a redactar.',
  'excel': '¡Hojas de cálculo! 📊 dime si quieres una fórmula.',
  'powerpnt': '¿Una presentación? 🎤 te ayudo con las ideas.',
  'photoshop': '¡Modo creativo! 🎨',
  'spotify': '🎵 buena música para concentrarse~',
  'discord': '¿Charlando? 💬',
  'steam': '¡A jugar! 🎮 descansa un ratito, te lo mereces.'
};
function awareTick() {
  if (gamingActive || !config.aware || process.platform !== 'win32') return;
  const ps = 'Add-Type \'using System;using System.Runtime.InteropServices;using System.Text;public class W{[DllImport("user32.dll")]public static extern IntPtr GetForegroundWindow();[DllImport("user32.dll")]public static extern int GetWindowThreadProcessId(IntPtr h,out int p);}\';$h=[W]::GetForegroundWindow();$p=0;[void][W]::GetWindowThreadProcessId($h,[ref]$p);(Get-Process -Id $p).ProcessName';
  execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 4000 }, (err, out) => {
    if (err || !out) return;
    const proc = out.trim().toLowerCase();
    work.lastActive = Date.now();
    if (!proc || proc === lastApp) return;
    lastApp = proc;
    const msg = APP_COMMENTS[proc];
    if (msg && config.bubble && fox.mode !== 'sleep' && !dockOpen() && Math.random() < 0.6) sendFox('fox:say', msg);
  });
}

// ---------- Modo trabajo: sensor de ACTIVIDAD global (no registra qué teclas) ----------
// Lee solo CUÁNTAS teclas se pulsaron (un número), si el ratón se movió y si hubo clic.
// Nunca traduce teclas a letras ni guarda su identidad. Funciona con cualquier teclado.
const PS_SENSOR = [
  `$ErrorActionPreference='SilentlyContinue'`,
  `Add-Type -AssemblyName System.Windows.Forms`,
  `Add-Type 'using System;using System.Runtime.InteropServices;public class K{[DllImport("user32.dll")]public static extern short GetAsyncKeyState(int k);}'`,
  `$px=-1;$py=-1`,
  `while($true){$n=0;for($i=8;$i -le 190;$i++){if([K]::GetAsyncKeyState($i) -band 1){$n++}};$p=[System.Windows.Forms.Cursor]::Position;$mv=0;if($p.X -ne $px -or $p.Y -ne $py){$mv=1};$px=$p.X;$py=$p.Y;$lb=0;if([K]::GetAsyncKeyState(1) -band 1){$lb=1};$rb=0;if([K]::GetAsyncKeyState(2) -band 1){$rb=1};Write-Output ("{0} {1} {2} {3} {4} {5}" -f $n,$mv,$lb,$rb,$p.X,$p.Y);Start-Sleep -Milliseconds 160}`
].join(';');

let sensor = null, sensorBuf = '';
let workFocus = false, workIdleStage = 0, workIdleNext = 0;
const act = { typingUntil: 0 };
const IDLE_SEQ = ['stretch', 'yawn', 'lookaround'];
const focusPhrases = ['¡A concentrarse! 🤓', '¡Modo trabajo activado! 💪', 'Aquí vamos~ 🤓✨', '¡Dale que tú puedes! 🔥'];
const donePhrases = ['¡Buen trabajo! 🎉 Descansa un poco.', '¡Lo lograste! 🧡 Te lo ganaste.', '¡Terminamos esa tanda! 🎊', '¡Uf, buen rato de trabajo! ☕'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

function startSensor() {
  if (sensor || process.platform !== 'win32') return;
  try {
    sensor = execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', PS_SENSOR], { windowsHide: true });
    sensor.stdout.on('data', (d) => {
      sensorBuf += d;
      let i;
      while ((i = sensorBuf.indexOf('\n')) >= 0) { const line = sensorBuf.slice(0, i); sensorBuf = sensorBuf.slice(i + 1); onSensor(line.trim()); }
    });
    sensor.on('error', () => { sensor = null; });
    sensor.on('close', () => { sensor = null; });
  } catch { sensor = null; }
}
function stopSensor() { if (sensor) { try { sensor.kill(); } catch {} sensor = null; } }

function onSensor(line) {
  const a = line.split(' ').map(Number);
  if (a.length < 6 || a.some(Number.isNaN)) return;
  const [n, mv, lb, rb] = a, x = a[4];
  const now = Date.now();
  const click = lb === 1 || rb === 1;
  let activity = false;

  if (n > 0) { act.typingUntil = now + 500; activity = true; }
  if (click) activity = true;
  if (mv === 1) { activity = true; if (config.workMode && !dockOpen() && !fox.play && !fox.dragOffset) fox.dir = x > (fox.x + FOX_W / 2) ? 1 : -1; }
  if (activity) { work.lastActive = now; fox.lastInteraction = now; }

  if (!config.workMode) return;
  const typing = now < act.typingUntil;
  if ((typing || click) && !workFocus) {
    workFocus = true; workIdleStage = 0;
    if (fox.mode === 'sleep') setMode('idle');
    sendFox('fox:work', { focus: true });
    if (now - (onSensor._lastGreet || 0) > 60000) { sendFox('fox:say', pick(focusPhrases)); onSensor._lastGreet = now; }
  }
  if (workFocus) sendFox('fox:activity', { typing, click, left: lb === 1, right: rb === 1, move: mv === 1 });
}

function workTick() {
  if (!config.workMode) return;
  const idle = Date.now() - work.lastActive;
  if (workFocus && idle > config.idleSecs * 1000) {
    // terminó la tanda: se quita las gafas, celebra y empieza a relajarse
    workFocus = false;
    sendFox('fox:work', { focus: false });
    sendFox('fox:idle-anim', 'celebrate');
    sendFox('fox:say', pick(donePhrases));
    workIdleStage = 1; workIdleNext = Date.now() + 9000;
  } else if (!workFocus && idle > config.idleSecs * 1000 && Date.now() > workIdleNext) {
    if (workIdleStage >= 1 && workIdleStage <= IDLE_SEQ.length) {
      sendFox('fox:idle-anim', IDLE_SEQ[workIdleStage - 1]);
      workIdleStage++; workIdleNext = Date.now() + 10000;
    } else if (fox.mode !== 'sleep') {
      setMode('sleep');
    }
  }
}

// ---------- Comandos locales (sin IA, gratis) ----------
const APP_ALIASES = {
  'calculadora': 'calc', 'calc': 'calc',
  'bloc de notas': 'notepad', 'bloc': 'notepad', 'notas': 'notepad', 'notepad': 'notepad', 'blocdenotas': 'notepad',
  'paint': 'mspaint', 'pinta': 'mspaint',
  'explorador': 'explorer', 'explorador de archivos': 'explorer', 'archivos': 'explorer', 'carpetas': 'explorer',
  'word': 'winword', 'excel': 'excel', 'powerpoint': 'powerpnt', 'power point': 'powerpnt',
  'vscode': 'code', 'vs code': 'code', 'visual studio code': 'code', 'codigo': 'code', 'editor de codigo': 'code',
  'chrome': 'chrome', 'google chrome': 'chrome', 'edge': 'msedge', 'microsoft edge': 'msedge', 'firefox': 'firefox',
  'terminal': 'wt', 'cmd': 'cmd', 'consola': 'cmd', 'simbolo del sistema': 'cmd', 'powershell': 'powershell',
  'spotify': 'spotify:', 'whatsapp': 'whatsapp:', 'discord': 'discord:', 'steam': 'steam:',
  'correo': 'outlookmail:', 'outlook': 'outlookmail:', 'calendario': 'outlookcal:',
  'camara': 'microsoft.windows.camera:', 'configuracion': 'ms-settings:', 'ajustes': 'ms-settings:',
  'panel de control': 'control', 'administrador de tareas': 'taskmgr'
};

// quita acentos y pasa a minúsculas
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
// quita artículos y palabras de relleno al inicio ("la calculadora", "el programa word"…)
const stripArticle = (s) => s.replace(/^(el|la|los|las|un|una|unos|unas|mi|mis|al|a|la\s+app|el\s+programa|la\s+aplicacion|programa|aplicacion|app)\s+/i, '').trim();

function resolveApp(name) {
  let n = stripArticle(norm(name));
  if (!n) return null;
  if (n === 'navegador' || n === 'browser' || n === 'internet') return { browser: true };
  if (APP_ALIASES[n]) return { target: APP_ALIASES[n] };
  // probar quitando una palabra final (p. ej. "calculadora de windows")
  const words = n.split(/\s+/);
  for (let i = words.length; i >= 1; i--) { const k = words.slice(0, i).join(' '); if (APP_ALIASES[k]) return { target: APP_ALIASES[k] }; }
  return { target: n }; // intento directo con 'start'
}

function launchApp(name) {
  const r = resolveApp(name);
  if (!r) return false;
  if (r.browser) { shell.openExternal('https://www.google.com'); return true; }
  const target = r.target;
  if (/^[a-z][\w.-]*:$/i.test(target)) { shell.openExternal(target); return true; }
  if (!/^[\w .()-]{1,60}$/.test(target)) return false;
  if (process.platform !== 'win32') return false;
  execFile('cmd.exe', ['/c', 'start', '""', target], { windowsHide: true }, (err) => {
    if (err) sendFox('fox:say', `No encontré "${name}" 😿`);
  });
  return true;
}

// Calculadora local (instantánea, sin modelo). Solo números y operadores.
function tryCalc(text) {
  let m = text.match(/^(?:cu[aá]nto\s+(?:es|son|da|vale)|calcula(?:me)?|resultado\s+de)\s+(.+?)\??$/i);
  let expr = m ? m[1] : (/^[\d\s().,+\-*/x×÷%^]+$/.test(text) ? text : null);
  if (!expr) return null;
  const clean = expr.replace(/×/g, '*').replace(/÷/g, '/').replace(/\^/g, '**').replace(/x/gi, '*').replace(/,/g, '.').replace(/[^0-9.+\-*/()%\s*]/g, '').trim();
  if (!/\d/.test(clean) || !/[+\-*/%]/.test(clean)) return null;
  try {
    const v = Function('"use strict";return (' + clean + ')')();
    if (typeof v === 'number' && isFinite(v)) return { done: true, say: expr.trim() + ' = ' + (Math.round(v * 1e6) / 1e6) };
  } catch {}
  return null;
}

function runCommand(raw) {
  const text = raw.trim().replace(/^[¿¡\s]+/, '').replace(/[\s!¡.?]+$/, '');
  let m;
  fox.lastInteraction = Date.now(); work.lastActive = Date.now();

  if (/^(esc[uú]chame|ac[tt]iva (la )?escucha|modo voz|oye mis comandos)$/i.test(text)) { setWake(true); return { done: true }; }
  if (/^(deja de escuchar|no escuches|desactiva (la )?escucha|silencio voz)$/i.test(text)) { setWake(false); return { done: true }; }
  if (/^(qu[eé]date quieto|no te muevas|quieto ah[ií]|deja de pasear|no camines|stay)$/i.test(text)) { config.walk = false; saveConfig(); broadcastConfig(); return { done: true, say: '¡Me quedo quietecito! 🧎' }; }
  if (/^(pasea|camina|mu[eé]vete|explora|date una vuelta)$/i.test(text)) { config.walk = true; saveConfig(); broadcastConfig(); return { done: true, say: '¡A pasear! 🦊' }; }
  if (/^(modo juego|modo gaming|gaming|juego)\s*(on|off|activar|desactivar)?$/i.test(text)) { const off=/off|desactivar/i.test(text); if (off) exitGaming(); else enterGaming(); return { done: true }; }
  if (/^(cerebro|brain)\s+(on|off|activar|desactivar)$/i.test(text)) { config.brain = /on|activar/i.test(text); saveConfig(); broadcastConfig(); if (config.brain) brain.warm(); return { done: true, say: config.brain ? '¡Cerebro activado! 🧠✨ (cargando el modelo…)' : 'Cerebro apagado 😌' }; }
  if (/^(modo trabajo|trabajar|trabajo|concentra|concentrate|concéntrate|focus)$/i.test(text)) { setWorkMode(true); return { done: true }; }
  if (/^(descansa|descanso|relax|fin|termine|terminé|salir del trabajo)$/i.test(text)) { setWorkMode(false); return { done: true, say: '¡A descansar! 🧡' }; }
  if ((m = text.match(/^(juega|jugar|play|atrapame|atrápame|persigue)/i))) { setPlay(true); return { done: true, say: '¡A jugar! Atrápame~ 🦊' }; }
  if (/^(quieto|para|basta|stop|ya)$/i.test(text)) { setPlay(false); return { done: true, say: '¡Uf! Me cansé 😊' }; }
  if ((m = text.match(/^(me llamo|llamame|llámame|soy)\s+(.+)/i))) { config.userName = m[2].trim().slice(0, 30); saveConfig(); broadcastConfig(); return { done: true, say: `¡Mucho gusto, ${config.userName}! 🧡` }; }
  if (/^(optimiza|optimizar|libera (la )?ram|optimiza (el )?pc|acelera (el )?pc|limpia (la )?memoria|optimiza la red)$/i.test(text)) { runMaintenance('optimize'); return { done: true }; }
  if (/^(ordena|organiza|limpia) (mi |el )?escritorio$/i.test(text) || /escritorio.*(profesional|bonito|ordenado)|haz que mi escritorio/i.test(text)) { runMaintenance('desktop'); return { done: true }; }
  if (/^(ordena|organiza) (mis |las )?descargas$/i.test(text)) { watcher.organizeNow(); return { done: true }; }
  if (/(junta|agrupa|une).*(repetid|duplicad|mismo nombre|versiones|familias)/i.test(text)) { watcher.organizeFamilies(); return { done: true }; }
  if (/(anti ?adblock|quita.*(adblock|muro|bloqueador)|bypass.*adblock|adblock.*(navegador|bypass|muro)|desactiva.*detector)/i.test(text)) { adblock.install(); return { done: true, say: 'Activando la ayuda anti-adblock en tus navegadores 🛡️' }; }
  if (/\btron\b|limpieza profunda|(limpia|limpiar|desinfecta|escanea)\w*.{0,25}(virus|amenazas|malware|troyanos)/i.test(text)) { openTron(); return { done: true, say: 'Abro la limpieza profunda de amenazas 🛡️' }; }
  if (/(traduc\w*|translate).{0,30}(pantalla|captura|lo que veo)/i.test(text)) { translateScreen(config.translateLang || 'Español'); return { done: true, say: 'Capturo la pantalla y la traduzco 🌐' }; }
  if (/^(traductor|abr(e|ir) (el )?traductor|traduc(e|ir) (un |unos |mis )?(archivos?|documentos?|pdfs?|im[aá]gen(es)?|fotos?))/i.test(text)) { openTranslate(); return { done: true, say: 'Abriendo el traductor 🌐 Arrastra ahí tus archivos.' }; }
  if (/^(repara(r)?|arregla(r)?|revisa(r)?|diagn[oó]stic\w*) (mi |el )?(pc|equipo|computador\w*|ordenador)$/i.test(text)) { openRepair(); setTimeout(() => repair.diagnose(), 900); return { done: true, say: 'Reviso tu equipo y te digo qué reparar 🛠️' }; }
  if (/(repar|arregl|solucion|corrig|no (me )?(sirve|funciona|abre|abren|imprime|suena|carga|conecta|responde|inicia)|se (me )?(traba|cuelga|congela|pega)|dej[oó] de (servir|funcionar)|est[aá] (trabad|colgad|congelad|lent)|aparecen? (ventanas|cmd)|ventanas? (negras?|de cmd))/i.test(text)) {
    const fx = repair.find(text);
    if (fx) { openRepair(fx.id); return { done: true, say: 'Tengo un arreglo para eso: ' + fx.title + ' 🛠️' }; }
  }
  if (/^(asistente( de instalaci[oó]n)?|requisitos|revisa (los )?componentes|qu[eé] (me )?falta (para kitsu)?)$/i.test(text)) { openSetup(); return { done: true, say: 'Reviso tu equipo y lo que le falta a Kitsu 🧰' }; }
  if (/^(modo (proyecto|desarrollador|programador|dev)|abr(e|ir) (el )?modo (proyecto|desarrollador)|proyectos?|programar|ide)$/i.test(text)) { openProject(); return { done: true, say: 'Abro el modo Proyecto 🧑‍💻 Elige tu carpeta y dime qué hacemos.' }; }
  if ((m = text.match(/^(proyecto|dev|programador)\s*[:,]\s*(.{4,})$/i))) { openProject(m[2]); return { done: true, say: 'Te lo dejo listo en el modo Proyecto 🧑‍💻' }; }
  if (/^(transcrib|transcripci[oó]n|abrir? transcrip|panel de transcrip)/i.test(text)) { openTranscribe(); return { done: true, say: 'Abriendo el panel de transcripción 📝' }; }
  if (/(escucha|transcrib|resume).*(mi pc|la llamada|la reuni[oó]n|el audio|la videollamada|lo que suena|el video|la conversaci[oó]n)/i.test(text)) { openTranscribe(); setTimeout(() => transcribe.startLive(), 600); return { done: true, say: 'Voy a escuchar y transcribir el audio de tu PC 🎧' }; }
  if (/(detén|deten|para|detener).*(escucha|transcrip|la llamada)/i.test(text)) { transcribe.stopLive(); return { done: true, say: 'Detuve la transcripción en vivo ✋' }; }
  if (/^(ordena|organiza|limpia) (mis |los )?documentos$/i.test(text)) { runMaintenance('documents'); return { done: true }; }
  if (/^(cierra|cerrar|limpia) (las )?(ventanas|pesta[nñ]as) repetidas/i.test(text)) { cleanDupNow(); return { done: true }; }

  // Calculadora instantánea: "¿cuánto es 15 × 8?", "calcula 3*(4+2)", "15 x 8"
  const calc = tryCalc(text); if (calc) return calc;

  const low = norm(text);

  // ---- Multimedia (teclas de medios) ----
  if (/^(pausa|pausar|pause|pausa la (musica|cancion|reproduccion)|detener|reanuda|reanudar|continua la (musica|cancion)|play\/pause)$/.test(low)) { sys.media('playpause'); return { done: true, say: '⏯️' }; }
  if (/^(siguiente|proxima|proximo|pasa (la cancion|de cancion|a la siguiente)|avanza cancion|next)$/.test(low)) { sys.media('next'); return { done: true, say: '⏭️ Siguiente' }; }
  if (/^(anterior|previa|cancion anterior|regresa (la cancion|de cancion)|rebobina|retrocede cancion|prev|back)$/.test(low)) { sys.media('prev'); return { done: true, say: '⏮️ Anterior' }; }
  if (/^(sube (el )?volumen|mas volumen|volumen \+|sube el sonido)$/.test(low)) { sys.media('volup', 4); return { done: true, say: '🔊 +' }; }
  if (/^(baja (el )?volumen|menos volumen|volumen -|baja el sonido)$/.test(low)) { sys.media('voldown', 4); return { done: true, say: '🔉 -' }; }
  if (/^(silencia|silencio|mute|quita el sonido|activa el sonido)$/.test(low)) { sys.media('mute'); return { done: true, say: '🔇' }; }
  if (/^(deten la musica|para la musica|para el audio|detener audio|stop musica)$/.test(low)) { sys.media('stop'); return { done: true, say: '⏹️' }; }

  // ---- Captura y grabación ----
  if (/^(captura|screenshot|pantallazo|toma(me)? una captura|captura de pantalla|haz una captura)$/.test(low)) { takeScreenshot(); return { done: true }; }
  if (/^(graba|grabar|inicia (la )?grabacion|empieza a grabar|graba la pantalla|para (de )?grabar|deten (la )?grabacion|termina la grabacion|parar grabacion)$/.test(low)) { toggleRecord(); return { done: true }; }

  // ---- Cerrar apps (con autorización) ----
  if ((m = text.match(/^(cierra|cerrar|close|mata)\s+(.+)/i))) { closeAppConfirmed(m[2].trim()); return { done: true }; }

  // ---- ¿Dónde estoy? ----
  if (/^(donde estoy|mi ubicacion|cual es mi ubicacion|en donde estoy|ubicacion)$/.test(low)) {
    return { done: true, say: geo ? `Estás en ${geo.city}, ${geo.regionName} (${geo.country}) 📍` : 'Aún no sé tu ubicación 😿 (necesito internet)' };
  }

  // YouTube: "pon/reproduce X", "busca X en youtube", "abre el navegador y busca una canción en youtube"
  if (/\byoutube\b|\byt\b/.test(low) || /^(pon|reproduce|play|ponme)\b/.test(low)) {
    const FILL = new Set(['abre', 'abreme', 'abrir', 've', 'a', 'al', 'pon', 'ponme', 'reproduce', 'play', 'busca', 'buscame', 'buscar', 'quiero', 'quisiera', 'me', 'gustaria', 'puedes', 'porfa', 'favor', 'por', 'el', 'la', 'los', 'las', 'un', 'una', 'unos', 'unas', 'navegador', 'browser', 'internet', 'google', 'en', 'de', 'del', 'cancion', 'canciones', 'video', 'videos', 'musica', 'tema', 'temas', 'y', 'e', 'youtube', 'yt', 'que']);
    const q = text.split(/\s+/).filter((w) => { const n = norm(w.replace(/[¿?¡!.,]/g, '')); return n && !FILL.has(n); }).join(' ').trim();
    // si el usuario pide una lista explícita, mostramos resultados; si no, reproducimos el primero
    const wantList = /\b(lista|resultados|busca(?:r)?|opciones)\b/i.test(text) && !/\b(pon|reproduce|play|ponme)\b/i.test(text);
    if (q) {
      if (wantList) { shell.openExternal('https://www.youtube.com/results?search_query=' + encodeURIComponent(q)); return { done: true, say: '🎵 Resultados de ' + q }; }
      playYouTube(q); return { done: true, say: '▶️ Reproduciendo ' + q + ' 🎵' };
    }
    shell.openExternal('https://www.youtube.com/'); return { done: true, say: '¡Abriendo YouTube! 🎵' };
  }

  if ((m = text.match(/^(mapa|maps|c[oó]mo llegar a|como llegar a|ubicaci[oó]n de)\s+(.+)/i))) {
    shell.openExternal('https://www.google.com/maps/search/' + encodeURIComponent(m[2]));
    return { done: true, say: '¡Abriendo el mapa! 🗺️' };
  }
  if ((m = text.match(/^(busca|buscar|google|search|busca(?:me)?)\s+(.+)/i))) {
    const q = m[2].replace(/\b(en|por)\s+(google|internet|la web)\b/gi, '').trim();
    shell.openExternal('https://www.google.com/search?q=' + encodeURIComponent(q));
    return { done: true, say: '¡Buscando! 🔎 ' + q };
  }
  if ((m = text.match(/^(abre(?:me)?|abrir|open|ve a|inicia|ejecuta|lanza)\s+(.+)/i))) {
    const what = m[2].trim();
    if (/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(what)) {
      shell.openExternal(/^https?:/i.test(what) ? what : 'https://' + what);
      return { done: true, say: '¡Abriendo! 🌐' };
    }
    if (launchApp(what)) return { done: true, say: `¡Abriendo ${stripArticle(what)}! ✨` };
    return { done: true, say: `No sé abrir "${what}" 😿` };
  }
  // una sola palabra que es una app conocida (p. ej. "calculadora")
  if (!/\s/.test(text) && APP_ALIASES[norm(text)]) { launchApp(text); return { done: true, say: '¡Abriendo! ✨' }; }
  if (/^(chat nuevo|nuevo chat|new chat|limpia(r)? (el )?chat)$/i.test(text)) {
    sendBar('bar:new-chat');
    return { done: true, say: '¡Chat nuevo! 🍃' };
  }

  // ---- MODO JARVIS: activar / desactivar ----
  if (/^(modo jarvis|activa(r)? (el )?modo jarvis|jarvis on|enciende jarvis|activa jarvis)$/.test(low)) { setJarvis(true); return { done: true }; }
  if (/^(sal(ir)? del modo jarvis|desactiva(r)? (el )?modo jarvis|jarvis off|apaga jarvis|descansa jarvis)$/.test(low)) { setJarvis(false); return { done: true }; }
  if (/^(jarvis|hola jarvis|oye jarvis|a sus ordenes|estas ahi|estas ahí|me escuchas)$/.test(low)) { return { done: true, say: jarvisLine() }; }

  // ---- Recursos / Ollama ----
  if (/^(modo ahorro|ahorra recursos|activa (el )?ahorro|no consumas tanto|baja el consumo|optimiza (la )?ia)$/.test(low)) { setLowResource(true); return { done: true }; }
  if (/^(quita (el )?ahorro|desactiva (el )?ahorro|modo normal ia|sin ahorro)$/.test(low)) { setLowResource(false); return { done: true }; }
  if (/^(libera (la )?(ia|gpu|ollama|memoria)|descarga (el )?modelo|suelta la gpu|libera recursos)$/.test(low)) { if (brain.unload) brain.unload(); return { done: true, say: 'Listo, liberé la IA de la GPU/RAM 🧠💨' }; }

  // ---- Fecha y hora ----
  if (/^(que hora es|dime la hora|hora actual|que horas son|tienes la hora)$/.test(low)) {
    const d = new Date(); return { done: true, say: `Son las ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')} 🕐` };
  }
  if (/^(que dia es( hoy)?|que fecha es|fecha de hoy|dime la fecha|en que dia estamos)$/.test(low)) {
    const d = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    return { done: true, say: `Hoy es ${d} 📅` };
  }

  // ---- Energía del PC ----
  if (/^(bloquea( el)?( pc| equipo| computador(a)?)?|bloquear( el)? (pc|equipo)|lock)$/.test(low)) { sys.lock(); return { done: true, say: '🔒 Bloqueando' }; }
  if (/^(suspende( el pc)?|duerme( el)? (pc|equipo)|modo suspension|suspender|hiberna)$/.test(low)) { sys.sleep(); return { done: true, say: '😴 Suspendiendo' }; }
  if (/^(apaga( el)?( pc| equipo| computador(a)?)|apagar( el)? (pc|equipo))$/.test(low)) { powerAsk('apagar', () => sys.shutdown()); return { done: true }; }
  if (/^(reinicia( el)?( pc| equipo| computador(a)?)|reiniciar( el)? (pc|equipo)|reset)$/.test(low)) { powerAsk('reiniciar', () => sys.restart()); return { done: true }; }
  if (/^(cancela( el)? apagado|cancela( el)? reinicio|no apagues|detén el apagado|deten el apagado)$/.test(low)) { sys.cancelPower(); return { done: true, say: 'Apagado cancelado ✋' }; }

  // ---- Papelera / estado / batería ----
  if (/^(vacia|vaciar|limpia|limpiar) (la )?papelera( de reciclaje)?$/.test(low)) { sys.emptyRecycleBin((e) => sendFox('fox:say', e ? 'No pude vaciar la papelera 😿' : '🗑️ ¡Papelera vacía!')); return { done: true, say: 'Vaciando la papelera… 🗑️' }; }
  if (/^(estado del (pc|equipo)|como esta mi (pc|equipo)|rendimiento|cuanta ram|memoria (libre|usada)|como va el pc|uso de cpu|cpu)$/.test(low)) {
    sys.status((s) => sendFox('fox:say', s ? `CPU al ${s.cpu}% · RAM: ${s.ramUsed} de ${s.ramTot} GB usados · Disco C: ${s.diskFree} GB libres de ${s.diskTot} 💻` : 'No pude leer el estado 😿'));
    return { done: true };
  }

  // ---- Clima ----
  if (/^(que clima( hace)?|clima|que tiempo (hace|va a hacer)|el tiempo|temperatura|hace frio|hace calor|va a llover)$/.test(low)) {
    weather((w) => sendFox('fox:say', w ? `Ahora mismo${geo ? ' en ' + geo.city : ''}: ${w.desc || ''} ${w.temp}°C (sensación ${w.feels}°), humedad ${w.hum}%, viento ${w.wind} km/h 🌡️` : 'Aún no sé tu ubicación o no hay internet 😿'));
    return { done: true };
  }

  // ---- Brillo ----
  if (/^(sube (el )?brillo|mas brillo|aumenta (el )?brillo|brillo \+|mas claro)$/.test(low)) { sys.brightness('up', 15); return { done: true, say: '🔆 Subiendo brillo' }; }
  if (/^(baja (el )?brillo|menos brillo|reduce (el )?brillo|brillo -|mas oscuro la pantalla)$/.test(low)) { sys.brightness('down', 15); return { done: true, say: '🔅 Bajando brillo' }; }
  if ((m = low.match(/^(pon (el )?brillo (al? )?|brillo (al? )?)(\d{1,3})\s*%?$/))) { sys.brightness('set', parseInt(m[5], 10)); return { done: true, say: `🔆 Brillo al ${m[5]}%` }; }

  // ---- Modo oscuro / claro de Windows ----
  if (/^(modo oscuro|tema oscuro|(activa|pon|poner|activar)( el)? (modo|tema) oscuro|oscurece windows)$/.test(low)) { sys.darkMode(true); return { done: true, say: '🌙 Modo oscuro activado' }; }
  if (/^(modo claro|tema claro|(activa|pon|poner|activar)( el)? (modo|tema) claro|aclara windows)$/.test(low)) { sys.darkMode(false); return { done: true, say: '☀️ Modo claro activado' }; }

  // ---- Wi-Fi (desconectar es directo; apagar/encender puede pedir permisos) ----
  if (/^(desconecta(r)? (el )?wifi|apaga(r)? (el )?wifi|quita (el )?wifi|corta (el )?internet)$/.test(low)) { sys.wifi(false); return { done: true, say: '📶 Desconectando el Wi-Fi' }; }
  if (/^(conecta(r)? (el )?wifi|enciende (el )?wifi|activa (el )?wifi|reconecta (el )?wifi)$/.test(low)) { sys.wifi(true); return { done: true, say: '📶 Reconectando el Wi-Fi' }; }

  // ---- Memoria persistente ----
  if ((m = text.match(/^(recuerda(?:\s+que)?|anota(?:\s+que)?|memoriza|ten en cuenta que|no olvides que)\s+(.+)/i))) {
    memory.remember(m[2].trim()); return { done: true, say: 'Lo recordaré 🧠✨' };
  }
  if (/^(que recuerdas|que sabes de mi|que has memorizado|mi memoria|que tienes guardado)$/.test(low)) {
    const items = memory.all();
    if (!items.length) return { done: true, say: 'Aún no me has pedido recordar nada 🍃' };
    notify('Kitsu — lo que recuerdo 🧠', items.map((t, i) => `${i + 1}. ${t}`).join('\n'));
    return { done: true, say: 'Recuerdo: ' + items.slice(0, 6).join('; ') + (items.length > 6 ? '…' : '') };
  }
  if ((m = text.match(/^(olv[ií]date de|olvida(?:\s+de)?|borra de tu memoria|elimina el recuerdo de)\s+(.+)/i))) {
    const n = memory.forget(m[2].trim()); return { done: true, say: n ? `Olvidé ${n} cosa(s) 🧽` : 'No encontré eso en mi memoria 🤔' };
  }
  if (/^(olvidalo todo|borra (toda )?tu memoria|olvida todo|limpia tu memoria)$/.test(low)) { memory.forget('todo'); return { done: true, say: 'Borré toda mi memoria 🧽' }; }
  if (/^(bateria|batería|cuanta bateria|cuánta batería|nivel de bateria|cuanto me queda de bateria)$/.test(low)) {
    sys.battery((b) => sendFox('fox:say', b ? `Batería al ${b.percent}%${b.charging ? ' y cargando 🔌' : ` 🔋${b.minutes ? ` (~${Math.round(b.minutes / 60)} h)` : ''}`}` : 'No tienes batería o es un equipo de escritorio 🔌'));
    return { done: true };
  }

  // ---- Abrir carpetas del usuario ----
  if ((m = low.match(/^(abre|abrir|muestra|ve a)\s+(mis\s+)?(descargas|documentos|imagenes|imágenes|escritorio|musica|música|videos|vídeos)$/))) {
    const map = { descargas: 'downloads', documentos: 'documents', imagenes: 'pictures', 'imágenes': 'pictures', escritorio: 'desktop', musica: 'music', 'música': 'music', videos: 'videos', 'vídeos': 'videos' };
    try { shell.openPath(app.getPath(map[m[3]])); } catch {}
    return { done: true, say: `¡Abriendo ${m[3]}! 📂` };
  }

  // ---- "¿Qué descargué?" / mis recientes (lo más reciente primero) ----
  if (/^(que descargue|qué descargué|mis recientes|ultimas descargas|últimas descargas|que baje|archivos recientes|que use ultimamente)$/.test(low)) {
    watcher.recentNames((names) => {
      if (!names.length) { sendFox('fox:say', 'No veo archivos recientes 🍃'); return; }
      sendFox('fox:say', 'Lo último que usaste: ' + names.slice(0, 6).join(', ') + ' 🕐');
      notify('Kitsu — recientes 🕐', names.slice(0, 10).map((n, i) => `${i + 1}. ${n}`).join('\n'));
    });
    return { done: true };
  }

  // ---- Diversión ----
  if (/^(cuentame un chiste|dime un chiste|un chiste|chiste|hazme reir|cuéntame un chiste)$/.test(low)) { return { done: true, say: JOKES[Math.floor(Math.random() * JOKES.length)] }; }
  if (/^(cara o (cruz|sello)|lanza una moneda|tira una moneda|moneda)$/.test(low)) { return { done: true, say: Math.random() < 0.5 ? '¡Cara! 🪙' : '¡Cruz! 🪙' }; }
  if ((m = low.match(/^(lanza (un )?dado|tira (un )?dado|dado|un numero del 1 al (\d+)|numero al azar( del 1 al (\d+))?)/))) {
    const max = parseInt(m[4] || m[6], 10) || 6; return { done: true, say: `🎲 ${1 + Math.floor(Math.random() * max)}` };
  }

  // ---- Temporizador / pomodoro ----
  if ((m = low.match(/^(temporizador|cronometro|cronómetro|pomodoro|avisame|avísame|recuerdame|recuérdame)\s+(?:en\s+|de\s+|dentro de\s+)?(\d+)\s*(segundos?|seg|minutos?|min|horas?|h)\b(?:\s+(?:para|de|que)\s+(.+))?/))) {
    const n = parseInt(m[2], 10); const unit = m[3]; const what = (m[4] || '').trim();
    const ms = /hora|h$/.test(unit) ? n * 3600000 : /seg/.test(unit) ? n * 1000 : n * 60000;
    if (ms > 0 && ms <= 6 * 3600000) {
      setTimeout(() => { notify('Kitsu — temporizador ⏰', what ? '¡' + what + '!' : '¡Se acabó el tiempo!'); sendFox('fox:say', (what ? '⏰ ' + what : '⏰ ¡Tiempo!')); }, ms);
      return { done: true, say: `⏰ Listo, te aviso en ${n} ${unit}${what ? ' para ' + what : ''}` };
    }
  }

  // ---- ¿Qué puedes hacer? (ayuda) ----
  if (/^(que puedes hacer|ayuda|comandos|opciones|que sabes hacer|para que sirves|help|lista de comandos)$/.test(low)) {
    const h = 'Pídeme lo que quieras con tus palabras: revisar o cambiar cosas de tu PC (discos, archivos, programas, procesos, instalar DirectX/Java/Visual C++, optimizar juegos), mirar tu pantalla, buscar en internet con fuentes, liberar VRAM y RAM, abrir el gestor de almacenamiento (qué ocupa más, basura y duplicados) o traducir archivos. Además puedo: abrir apps y webs, buscar en Google/YouTube, decir la hora, fecha y el clima, bloquear/suspender/apagar el PC, subir/bajar el brillo, modo oscuro o claro, conectar/desconectar el Wi-Fi, ver batería, CPU y estado, vaciar la papelera, ordenar tus descargas, decirte lo más reciente, quitar muros de adblock, capturas, control de música, temporizadores, recordar datos ("recuerda que…") y charlar con mi cerebro local. Di "Kitsu, modo jarvis" o pulsa Ctrl+Espacio para escucharte siempre.';
    notify('Kitsu — ¿Qué puedo hacer? 🦊', h); return { done: true, say: h };
  }

  return { done: false };
}

const JOKES = [
  '¿Qué hace una abeja en el gimnasio? ¡Zum-ba! 🐝',
  '¿Por qué los programas no se enferman? Porque tienen antivirus 😄',
  '¿Cómo se despiden los químicos? Ácido un placer 🧪',
  '¿Qué le dijo un bit al otro? Nos vemos en el bus 💾',
  'Tengo un chiste de UDP, pero no sé si te llegará 📡',
  '¿Por qué el libro de mates estaba triste? Tenía demasiados problemas 📘',
  'Iba a contarte un chiste de la nube… pero mejor lo guardo ☁️'
];

function jarvisLine() {
  const n = config.userName ? ', ' + config.userName : '';
  const L = [`A sus órdenes${n} 🦊`, `Aquí estoy${n}. ¿En qué te ayudo?`, `Dime${n}, te escucho 👂`, `Listo para lo que necesites${n} ✨`];
  return L[Math.floor(Math.random() * L.length)];
}

function setJarvis(v) {
  config.jarvis = !!v;
  if (v) { config.wake = true; config.readAloud = true; }
  saveConfig();
  if (v) { if (!gamingActive) voice.start(); } else { voice.stop(); }
  broadcastConfig();
  sendFox('fox:say', v ? jarvisLine() + ' (Modo Jarvis activado: di "Kitsu, ..." cuando quieras 🎙️)' : 'Salgo del modo Jarvis. Dejo de escuchar 🤫');
}

// Confirmar apagar/reiniciar antes de hacerlo (acción delicada)
function powerAsk(what, action) {
  dialog.showMessageBox({
    type: 'warning', buttons: [what === 'apagar' ? 'Apagar' : 'Reiniciar', 'Cancelar'], defaultId: 1, cancelId: 1,
    title: 'Kitsu', message: `¿Seguro que quieres ${what} el equipo?`, detail: 'Tendrás 20 segundos para cancelar diciendo "Kitsu, cancela el apagado".'
  }).then((r) => { if (r.response === 0) { action(); sendFox('fox:say', what === 'apagar' ? '🛑 Apagando en 20 s…' : '🔄 Reiniciando en 20 s…'); } }).catch(() => {});
}

// ---------- Servidor local para la extensión del navegador ----------
function startBridge() {
  const server = http.createServer((req, res) => {
    // Solo la extensión: exige cabecera propia (las webs no pueden enviarla sin CORS, que no damos)
    if (req.method === 'OPTIONS' || req.headers['x-kitsu'] !== '1') { res.writeHead(403); res.end(); return; }
    if (req.method === 'GET' && req.url === '/ping') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}'); return; }
    if (req.method === 'POST' && (req.url === '/ask' || req.url === '/command')) {
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 200000) req.destroy(); });
      req.on('end', () => {
        try {
          const j = JSON.parse(body || '{}');
          if (req.url === '/command') {
            const r = runCommand(String(j.text || ''));
            if (r.say) sendFox('fox:say', r.say);
            if (!r.done) askKitsu(String(j.text || ''));
          } else {
            askKitsu(String(j.text || ''));
            sendFox('fox:say', '¡Voy! 🦊');
          }
          res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"ok":true}');
        } catch { res.writeHead(400); res.end(); }
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  server.on('error', (e) => console.error('Puente de extensión:', e.message));
  server.listen(PORT, '127.0.0.1');
}

// ---------- Bandeja ----------
function buildMenu() { return Menu.buildFromTemplate(menuTemplate()); }
function menuTemplate() {
  return ([
    { label: '💬 Abrir chat de Kitsu', click: showDock },
    { label: '🧑‍💻 Modo Proyecto (programar y trabajar con IA local)', click: () => openProject() },
    { label: '🧰 Asistente de instalación y requisitos', click: () => openSetup() },
    { label: '📝 Transcripción (audios y llamadas en vivo)', click: () => openTranscribe() },
    { label: '🌐 Traductor (archivos, PDF, imágenes y capturas)', click: () => openTranslate() },
    { label: '🛠️ Reparar PC (arreglos automáticos)', click: () => openRepair() },
    { label: '🛡️ Limpieza profunda de amenazas (Tron)', click: () => openTron() },
    { label: '💾 Gestor de almacenamiento (qué ocupa más, basura y duplicados)', click: () => openStorage() },
    { label: '🧹 Liberar VRAM y RAM', click: () => freeMemory({}) },
    { label: 'Preguntar sobre lo copiado (Ctrl+Shift+L)', click: () => askKitsu(clipboard.readText()) },
    { type: 'separator' },

    { label: '📁 Organizar y archivos', submenu: [
      { label: 'Vigilar descargas y ordenar', type: 'checkbox', checked: config.watch, click: (i) => { config.watch = i.checked; saveConfig(); i.checked ? watcher.start() : watcher.stop(); broadcastConfig(); } },
      { label: 'Nivel de orden automático', submenu: [
        { label: 'Suave — no mueve nada solo (recomendado)', type: 'radio', checked: (config.orgMode || 'suave') === 'suave', click: () => setOrgMode('suave') },
        { label: 'Medio — ordena archivos sueltos por tipo', type: 'radio', checked: config.orgMode === 'medio', click: () => setOrgMode('medio') },
        { label: 'Agresivo — ordena archivos y agrupa carpetas', type: 'radio', checked: config.orgMode === 'agresivo', click: () => setOrgMode('agresivo') }
      ] },
      { type: 'separator' },
      { label: 'Ordenar mis descargas ahora', click: () => watcher.organizeNow() },
      { label: 'Juntar nombres repetidos (Descargas + Documentos) 🧩', click: () => watcher.organizeFamilies() },
      { label: 'Ordenar mis Documentos…', click: () => runMaintenance('documents') },
      { type: 'separator' },
      { label: 'Escritorio', submenu: [
        { label: 'Ordenar el Escritorio…', click: () => runMaintenance('desktop') },
        { label: 'Organización activa (grupos de Kitsu)', type: 'checkbox', checked: !!config.deskGroups, click: (i) => { desktopOrg.setActive(i.checked); broadcastConfig(); } },
        { label: 'Restaurar escritorio de Windows', click: () => desktopOrg.restoreNativeDesktop() },
        { label: 'Mover archivos del Escritorio a carpetas…', click: () => runMaintenance('desktop-move') }
      ] }
    ] },

    { label: '🧹 Mantenimiento del PC', submenu: [
      { label: 'Diagnóstico del PC', click: () => runMaintenance('diag') },
      { label: 'Optimizar (RAM + red)', click: () => runMaintenance('optimize') },
      { label: 'Limpiar temporales…', click: () => runMaintenance('clean') },
      { label: 'Optimizar automáticamente', type: 'checkbox', checked: config.autoOptimize, click: (i) => { config.autoOptimize = i.checked; saveConfig(); startAutoOptimize(); broadcastConfig(); } },
      { type: 'separator' },
      { label: 'Cerrar ventanas de navegador repetidas…', click: () => cleanDupNow() },
      { label: 'Hacerlo automáticamente (nunca con audio)', type: 'checkbox', checked: config.autoCloseDup, click: (i) => { config.autoCloseDup = i.checked; saveConfig(); startAutoDup(); broadcastConfig(); } }
    ] },

    { label: '🧠 Rendimiento y recursos', submenu: [
      { label: 'Optimizar Ollama según mi RAM (automático) 🤖', type: 'checkbox', checked: config.autoResource !== false, click: (i) => setAutoResource(i.checked) },
      { label: 'Ajustar ahora a mi RAM', click: () => { try { resources.apply(); } catch {} } },
      { label: '🪫 Ahorro de recursos (libera la IA al terminar)', type: 'checkbox', checked: !!config.lowResource, click: (i) => setLowResource(i.checked) },
      { label: '🧹 Liberar VRAM y RAM ahora', click: () => freeMemory({}) },
      { label: '⏻ Al cerrar Kitsu, apagar la IA de la GPU (Ollama + whisper)', type: 'checkbox', checked: config.freeOnQuit !== false, click: (i) => { config.freeOnQuit = i.checked; saveConfig(); broadcastConfig(); } },
      { label: '🦙 Cerrar Ollama al salir y abrirlo con Kitsu', type: 'checkbox', checked: config.closeOllamaOnExit !== false, click: (i) => { config.closeOllamaOnExit = i.checked; saveConfig(); broadcastConfig(); } },
      { type: 'separator' },
      { label: gamingActive ? '🎮 Modo gaming ACTIVO (clic para salir)' : '🎮 Entrar en modo gaming', click: () => gamingActive ? exitGaming() : enterGaming() },
      { label: 'Modo gaming automático', type: 'checkbox', checked: config.gaming, click: (i) => setGamingAuto(i.checked) },
      { label: config.workMode ? '✅ Modo trabajo (activo)' : '🤓 Activar modo trabajo', click: () => setWorkMode(!config.workMode) }
    ] },

    { label: '🌐 Navegadores', submenu: [
      { label: 'Widescreen de video (estirar a los bordes) 🖥️', submenu: [
        { label: 'Atajo: Alt + W  — estira el video a toda la pantalla', enabled: false },
        { label: 'Alt + Shift + W — rellena sin deformar (recorta)', enabled: false },
        { label: 'Doble Esc o Alt+W de nuevo para salir', enabled: false },
        { type: 'separator' },
        { label: 'Funciona en YouTube y cualquier reproductor', enabled: false },
        { label: 'Activar en mis navegadores', click: () => adblock.install() }
      ] },
      { label: 'Ayuda anti-adblock 🛡️', submenu: [
        { label: 'Activar (abrir navegadores con la ayuda cargada)', click: () => adblock.install() },
        { label: 'Cargar manualmente (abrir extensiones + copiar carpeta)', click: () => adblock.loadUnpacked() },
        { label: 'Abrir la carpeta de la extensión', click: () => { shell.openPath(adblock.extDir()); } }
      ] }
    ] },

    { label: '🎙️ Voz y asistente', submenu: [
      { label: config.jarvis ? '🎙️ Modo Jarvis (activo)' : '🎙️ Activar Modo Jarvis', type: 'checkbox', checked: !!config.jarvis, click: (i) => setJarvis(i.checked) },
      { label: 'Leer respuestas en voz alta', type: 'checkbox', checked: config.readAloud, click: (i) => { config.readAloud = i.checked; saveConfig(); broadcastConfig(); } }
    ] },

    { label: '🦊 Zorrito', submenu: [
      { label: fox.play ? 'Dejar de jugar' : 'Jugar (perseguir el cursor)', click: () => setPlay(!fox.play) },
      { label: 'Pasear por el escritorio', type: 'checkbox', checked: config.walk, click: (i) => { config.walk = i.checked; saveConfig(); broadcastConfig(); } },
      { label: 'Saludarme según la hora', type: 'checkbox', checked: config.greet, click: (i) => { config.greet = i.checked; saveConfig(); broadcastConfig(); } },
      { label: 'Avisarme si trabajo mucho', type: 'checkbox', checked: config.nudge, click: (i) => { config.nudge = i.checked; saveConfig(); broadcastConfig(); } },
      { label: 'Comentar según la app (Windows)', type: 'checkbox', checked: config.aware, click: (i) => { config.aware = i.checked; saveConfig(); broadcastConfig(); } },
      { type: 'separator' },
      { label: 'Mostrar / ocultar zorrito', click: () => { foxWin.isVisible() ? foxWin.hide() : foxWin.showInactive(); } },
      { label: 'Traer al centro', click: () => { const a = screen.getPrimaryDisplay().workArea; fox.x = a.x + a.width / 2 - FOX_W / 2; fox.y = a.y + 100; fox.vy = 0; setMode('fall'); } }
    ] },

    { type: 'separator' },
    { label: 'Actualizaciones 🔄', submenu: [
      { label: 'Buscar actualizaciones ahora', click: () => updater.check() },
      { label: 'Actualizar automáticamente', type: 'checkbox', checked: config.autoUpdate !== false, click: (i) => { config.autoUpdate = i.checked; saveConfig(); broadcastConfig(); } },
      { label: 'Kitsu v' + app.getVersion(), enabled: false }
    ] },
    { label: 'Salir', click: () => { app.isQuitting = true; app.quit(); } }   // al salir: libera VRAM/RAM y cierra Ollama
  ]);
}
function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(ASSETS, 'icon.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('Kitsu 🦊');
  tray.setContextMenu(buildMenu());
  tray.on('click', toggleDock);
}
function broadcastConfig() { const pc = pubConfig(); sendFox('config:changed', pc); sendBar('config:changed', pc); if (tray) tray.setContextMenu(buildMenu()); }
// Pedir una contraseña al usuario en el globo del zorro (para comprimidos protegidos).
let pwdAsk = { id: 0, cb: null };
function askPassword(name, opts, cb) {
  if (typeof opts === 'function') { cb = opts; opts = {}; }
  pwdAsk.id++; pwdAsk.cb = cb;
  if (foxWin && !foxWin.isDestroyed()) { try { foxWin.setIgnoreMouseEvents(false); foxWin.focus(); } catch {} }
  sendFox('fox:ask-password', { id: pwdAsk.id, name, retry: !!(opts && opts.retry) });
}
ipcMain.on('fox:password', (_e, d) => {
  if (!pwdAsk.cb || !d || d.id !== pwdAsk.id) return;
  const cb = pwdAsk.cb; pwdAsk.cb = null;
  cb(d.cancel ? null : String(d.value == null ? '' : d.value));
});

function setLowResource(v) {
  config.lowResource = !!v; saveConfig();
  if (v) { if (brain && brain.unload) brain.unload(); }   // libera Ollama ahora mismo
  broadcastConfig();
  sendFox('fox:say', v ? 'Modo ahorro: libero la IA en cuanto respondo, para no pisar tus juegos 🎮💚'
    : 'Modo ahorro apagado: la IA responde más rápido pero se queda cargada un rato ⚡');
}

function setOrgMode(m) {
  config.orgMode = m;
  config.organize = (m !== 'suave');   // compat con el resto del código
  saveConfig(); broadcastConfig();
  const txt = m === 'suave' ? 'No moveré nada solo; tú ordenas cuando quieras 🧎'
    : m === 'medio' ? 'Ordenaré los archivos sueltos por tipo, sin tocar tus carpetas 🗂️'
    : 'Ordenaré archivos y agruparé carpetas automáticamente 🧩';
  sendFox(txt);
}

// ---------- IPC ----------
ipcMain.on('fox:drag-start', () => { const p = screen.getCursorScreenPoint(); fox.dragOffset = { x: p.x - fox.x, y: p.y - fox.y }; fox.vx = 0; fox.vy = 0; fox.curSpeed = 0; fox.lastInteraction = Date.now(); setMode('drag'); });
ipcMain.on('fox:drag-end', () => {
  fox.dragOffset = null; fox.lastInteraction = Date.now();
  // conserva el impulso del lanzamiento (limitado) — se siente como soltar algo de verdad
  fox.vx = Math.max(-26, Math.min(26, fox.vx || 0)); fox.vy = Math.max(-22, Math.min(22, fox.vy || 0));
  setMode(config.walk ? 'fall' : 'settle');
});
// Un clic en el zorrito ABRE SU CHAT directamente (cómodo). Clic derecho = menú.
ipcMain.on('fox:click', () => {
  fox.lastInteraction = Date.now(); work.lastActive = Date.now(); if (fox.play) { setPlay(false); return; }
  // Personalizable: qué hace un clic en Kitsu (chat · lanzador · nada)
  const a = config.foxClick || 'chat';
  if (a === 'launcher') openLauncher(); else if (a === 'none') sendFox('fox:trick', 'wink'); else toggleDock();
});
ipcMain.on('fox:pet', () => { fox.lastInteraction = Date.now(); work.lastActive = Date.now(); if (fox.mode === 'sleep') setMode('idle'); });
ipcMain.on('fox:dblclick', () => { if (!fox.play) sendFox('fox:trick', ['spin', 'backflip', 'roll', 'wink'][Math.floor(Math.random() * 3)]); });
ipcMain.on('fox:play', (_e, v) => setPlay(!!v));
ipcMain.on('fox:menu', () => openLauncher());

// ================= Lanzador: el menú de Kitsu como panel visual (mismas opciones que el menú clásico) =================
let lnWin = null, lnItems = new Map();
function launcherModel() {
  lnItems = new Map();
  const walk = (items, pfx) => items.filter((it) => it.type !== 'separator' || true).map((it, i) => {
    const id = pfx + i;
    if (it.type === 'separator') return { sep: true };
    lnItems.set(id, it);
    const o = { id, label: String(it.label || ''), type: it.type || 'normal', checked: !!it.checked, enabled: it.enabled !== false };
    if (it.submenu) o.submenu = walk(it.submenu, id + '.');
    return o;
  });
  return {
    items: walk(menuTemplate(), ''), version: app.getVersion(), gaming: !!gamingActive,
    model: config.ollamaModel || '', jarvis: !!config.jarvis, work: !!config.workMode
  };
}
function openLauncher() {
  if (lnWin && !lnWin.isDestroyed()) { if (lnWin.isVisible()) { lnWin.hide(); return; } }
  const W = 820, H = 600;
  const cur = screen.getCursorScreenPoint();
  const wa = screen.getDisplayNearestPoint(cur).workArea;
  let x = Math.round(cur.x - W - 16), y = Math.round(cur.y - H / 2);
  if (x < wa.x + 8) x = Math.round(cur.x + 16);
  x = Math.max(wa.x + 8, Math.min(x, wa.x + wa.width - W - 8));
  y = Math.max(wa.y + 8, Math.min(y, wa.y + wa.height - H - 8));
  if (!lnWin || lnWin.isDestroyed()) {
    lnWin = new BrowserWindow({ width: W, height: H, x, y, frame: false, transparent: true, resizable: false, show: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      backgroundColor: '#00000000', title: 'Kitsu', webPreferences: { preload: path.join(__dirname, 'tools-preload.js'), contextIsolation: true, nodeIntegration: false } });
    lnWin.loadFile(path.join(__dirname, 'launcher.html'));
    lnWin.on('blur', () => { if (lnWin && !lnWin.isDestroyed() && !lnWin.webContents.isDevToolsOpened()) lnWin.hide(); });
    lnWin.on('closed', () => { lnWin = null; });
    lnWin.once('ready-to-show', () => { lnWin.show(); lnWin.focus(); });
  } else { lnWin.setBounds({ x, y, width: W, height: H }); lnWin.show(); lnWin.focus(); }
  lnWin.webContents.send('ln:model', launcherModel());
}
ipcMain.handle('ln:model', () => launcherModel());
ipcMain.handle('ln:status', async () => ({ ollama: await ollamaUp(1200).catch(() => false), ram: Math.round((1 - require('os').freemem() / require('os').totalmem()) * 100) }));
ipcMain.on('ln:run', (_e, { id, keep } = {}) => {
  const it = lnItems.get(String(id || ''));
  if (!it || typeof it.click !== 'function' || it.enabled === false) return;
  const fake = { checked: it.type === 'checkbox' ? !it.checked : it.type === 'radio' ? true : !!it.checked };
  if (!keep && lnWin && !lnWin.isDestroyed()) lnWin.hide();
  try { it.click(fake); } catch (e) { console.error('[Kitsu] lanzador', e); }
  if (keep && lnWin && !lnWin.isDestroyed()) setTimeout(() => lnWin.webContents.send('ln:model', launcherModel()), 150);
});
ipcMain.on('ln:hide', () => { if (lnWin && !lnWin.isDestroyed()) lnWin.hide(); });
ipcMain.on('ln:classic', () => { if (lnWin && !lnWin.isDestroyed()) lnWin.hide(); Menu.buildFromTemplate(menuTemplate()).popup(); });
ipcMain.on('fox:ignore', (_e, v) => { if (foxWin && !foxWin.isDestroyed()) foxWin.setIgnoreMouseEvents(!!v && fox.mode !== 'drag', { forward: true }); });
ipcMain.on('fox:mood', (_e, m) => setMood(m));
ipcMain.on('fox:say', (_e, t) => sendFox('fox:say', t));

// Barra de Kitsu
ipcMain.on('bar:hide', hideDock);
ipcMain.on('bar:expand', () => setExpanded(!expanded));
ipcMain.on('bar:settings', (_e, open) => { settingsOpen = !!open; });
// Asistente de PC para el chat del zorro: misma IA local + herramientas reales sobre Windows.
let shotHidden = null;
async function pcAsk(text) {
  const agentMod = require('./features/project/agent');
  const { createPcWorkspace } = require('./features/project/pc');
  setMood('think');
  try {
    if (!(await ensureOllama())) { sendBar('bar:answer', 'Ollama no está encendido: no puedo consultar tu PC ahora.'); return; }
    let model = config.projModel || config.ollamaModel || 'qwen2.5:7b';
    try { const inst = await require('./features/project/models').installed(); const pick = require('./features/project/router').chooseModel({ route: 'pc', kind: 'pc' }, inst, { preferred: config.mainModel }); if (pick.model && !config.projModel) model = pick.model; } catch (e) {}
    const ws = createPcWorkspace({
      lang: config.lang || config.langEff,
      confirm: async (q) => (await dialog.showMessageBox({ type: 'question', buttons: ['No', 'Sí, adelante'], defaultId: 0, cancelId: 0, noLink: true, title: 'Kitsu — ' + (q.title || 'Confirmar'), message: q.title || 'Confirmar', detail: String(q.detail || '') + (q.reasons && q.reasons.length ? '\n\nVa a: ' + q.reasons.join('; ') : '') })).response === 1,
      openPath: (p) => shell.openPath(p), openExternal: (u) => shell.openExternal(u),
      vision: (imgs, q) => require('./features/project/vision').describe(imgs, q),
      translateFile: (f, lang) => translate.translateFile(f, lang),
      web: config.projWeb !== false ? require('./features/project/web').createWeb({}) : null,
      beforeShot: async () => { shotHidden = BaseWindow.getAllWindows().filter((w) => w.isVisible() && !w.isDestroyed()); shotHidden.forEach((w) => w.setOpacity(0)); await new Promise((r) => setTimeout(r, 180)); },
      afterShot: async () => { (shotHidden || []).forEach((w) => { try { w.setOpacity(1); } catch (e) {} }); shotHidden = null; },
      python: (config.whisperPython && fs.existsSync(config.whisperPython)) ? config.whisperPython : path.join(require('os').homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe')
    });
    const rep = await agentMod.runTask({ ws, task: text, lang: config.lang || config.langEff, model, numCtx: +config.ollamaCtx || 8192, keepAlive: config.lowResource ? 0 : (config.ollamaKeepAlive || '30m'), maxSteps: /optimiz|arregl|solucion|haz que|hasta que|repara|no (abre|inicia|funciona)|lento|fps|instala|actualiza/i.test(text) ? 40 : 12, isGaming: () => false });
    const ans = rep.summary || 'No pude completar la consulta.';
    if (!dockOpen()) showDock();
    sendBar('bar:answer', ans); sendFox('fox:say', ans.replace(/[#*|`>-]/g, ' ').replace(/\s+/g, ' ').slice(0, 78) + (ans.length > 78 ? '…' : '')); speakText(ans.replace(/\|[^\n]*\|/g, '').replace(/[#*`>]/g, ''));
  } catch (e) { sendBar('bar:answer', 'No pude revisar tu PC: ' + e.message); }
  finally { setMood('normal'); }
}

// ---- Chat del zorro: entiende cualquier petición y la manda a la herramienta adecuada ----
const DOCK_STORAGE = /\b(gestor de almacenamiento|almacenamiento|que (es lo que )?(mas )?(me )?ocupa (mas )?(espacio|en (el|mi) (disco|pc))|archivos (mas |super )?pesados|archivos (duplicados|repetidos)|duplicados|libera(r)? espacio( en (el )?disco)?|limpia(r)? (la )?basura|borra(r)? (la )?basura|basura del (pc|disco))\b/;
const DOCK_MEM = /\b(libera|liberar|limpia|limpiar|vacia|vaciar|suelta|recupera)\b.{0,20}\b(vram|ram|memoria|gpu)\b/;
const DOCK_ACTION = /^(por favor |porfa |kitsu,? |oye,? )?(abre|abrir|cierra|cerrar|crea|crear|borra|borrar|elimina|eliminar|mueve|mover|copia|copiar|renombra|renombrar|instala|instalar|desinstala|desinstalar|actualiza|actualizar|busca(me)?|encuentra|descarga|descargar|configura|cambia|activa|desactiva|enciende|apaga|ejecuta|corre|lanza|limpia|optimiza|traduce|comprime|descomprime|extrae|organiza|ordena|revisa|verifica|comprueba|mide|quita|arregla|repara|soluciona|desfragmenta)\b/;
async function webAsk(text) {
  setMood('think');
  try {
    if (!(await ensureOllama())) { sendBar('bar:answer', 'Ollama no está encendido.'); return; }
    const W = require('./features/project/web'); const r = await W.createWeb({}).research(text, { pages: 3, maxChars: 2500 });
    if (!r.sources.length) { await brain.handle(text); return; }
    const L = require('./features/lang'); const lang = config.lang || config.langEff || 'es';
    const ctx = r.sources.map((x, i) => `[${i + 1}] ${x.title}\n${x.url}\n${x.text}`).join('\n\n---\n\n');
    const res = await fetch(OLLAMA_URL + '/api/chat', { method: 'POST', body: JSON.stringify({ model: config.mainModel || config.ollamaModel, stream: false, think: false, keep_alive: config.ollamaKeepAlive || '30m', messages: [{ role: 'system', content: 'Eres Kitsu.' + W.GROUNDED_SYS + '\n' + L.instruction(lang) + ' Sé breve (máximo 6 líneas).' }, { role: 'system', content: 'Fuentes web:\n\n' + ctx }, { role: 'user', content: text }], options: { temperature: 0.2, num_ctx: +config.ollamaCtx || 8192 } }) }).then((x) => x.json());
    const ans = String((res.message && res.message.content) || '').trim() + '\n\nFuentes:\n' + r.sources.map((x, i) => `${i + 1}. ${x.url}`).join('\n');
    if (!dockOpen()) showDock();
    sendBar('bar:answer', ans); sendFox('fox:say', ans.replace(/\[\d+\]/g, '').slice(0, 78) + '…'); speakText(ans.split('\n\nFuentes')[0].replace(/\[\d+\]/g, ''));
  } catch (e) { sendBar('bar:answer', 'No pude buscar: ' + e.message); } finally { setMood('normal'); }
}

ipcMain.handle('bar:input', (_e, text) => {
  cancelSpeech();               // el usuario envió algo nuevo: corta la voz anterior
  const low0 = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  if (/\b(actualiza(r|te)?|update|busca(r)? actualizaci[oó]n(es)?|hay (una )?(versi[oó]n nueva|actualizaci[oó]n))\b.*\b(kitsu|te|ti|zorro)?\b/.test(low0) && /kitsu|actualizaci[oó]n|versi[oó]n|actual[ií]zate|update/.test(low0) && !/\b(driver|controlador|windows|juego|programa|app|steam|java|directx|python|node)\b/.test(low0)) {
    updater.check(); return { done: true, say: 'Reviso GitHub ahora mismo 🔎 Si hay versión nueva verás la barra de descarga e instalación.' };
  }
  if (DOCK_MEM.test(low0) || /^(cierra|apaga|cerrar|apagar) (el )?ollama$/.test(low0)) {
    const close = /ollama/.test(low0);
    sendBar('bar:busy', true);
    freeMemory({ closeOllama: close }).then((r) => { const t = `🧹 Listo: RAM +${(r.ramFreed / 1024 ** 3).toFixed(1)} GB libres (${(r.after.ramFree / 1024 ** 3).toFixed(1)} GB disponibles) · VRAM −${(r.vramFreed / 1024 ** 3).toFixed(1)} GB${close ? ' · Ollama cerrado' : ''}.`; sendBar('bar:answer', t); sendFox('fox:say', t.slice(0, 78)); }).finally(() => sendBar('bar:busy', false));
    return { done: true, say: 'Liberando VRAM y RAM… 🧹' };
  }
  if (DOCK_STORAGE.test(low0) && !/\b(descargas|documentos|escritorio|imagenes|videos|carpeta)\b/.test(low0)) {
    const tab = /duplicad|repetid/.test(low0) ? 'duplicados' : /basura|libera/.test(low0) ? 'basura' : /pesad/.test(low0) ? 'pesados' : 'resumen';
    openStorage(tab);
    return { done: true, say: 'Abro el gestor de almacenamiento 💾' };
  }
  const r = runCommand(text);
  if (r.say) sendFox('fox:say', r.say);
  if (!r.done) {
    // El chat de Kitsu SIEMPRE lo resuelve la IA local (Ollama).
    sendBar('bar:busy', true);
    // Preguntas sobre tu PC (discos, hora, archivos, programas…) → asistente de PC con herramientas reales
    let cls = { route: 'chat' };
    try { cls = require('./features/project/router').classify(text, {}); } catch (e) {}
    const low = String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const pcOk = config.pcAccess !== false;
    // PC (preguntas o acciones con herramientas reales) · internet con fuentes · charla con el cerebro
    const job = pcOk && (cls.route === 'pc' || (DOCK_ACTION.test(low) && !['creative', 'design'].includes(cls.route))) && !cls.web ? pcAsk(text) : cls.web ? webAsk(text) : brain.handle(text);
    job.catch(() => {}).finally(() => sendBar('bar:busy', false));
  }
  return r;
});

ipcMain.handle('config:get', () => pubConfig());
ipcMain.handle('config:set', (_e, patch) => {
  const hadWork = config.workMode;
  for (const k of Object.keys(patch || {})) if (k in DEFAULTS) config[k] = patch[k];
  if (typeof config.geminiKey === 'string') config.geminiKey = config.geminiKey.trim();
  app.setLoginItemSettings({ openAtLogin: !!config.autostart });
  saveConfig(); broadcastConfig();
  if ('workMode' in (patch || {}) && patch.workMode !== hadWork) setWorkMode(config.workMode);
  if ('watch' in (patch || {})) { if (config.watch) watcher.start(); else watcher.stop(); }
  if (('watchDocuments' in (patch || {})) && config.watch) { watcher.stop(); watcher.start(); }   // re-vigilar con/ sin Documentos
  if ('wake' in (patch || {})) { if (config.wake && !gamingActive) voice.start(); else voice.stop(); }
  if ('gaming' in (patch || {})) setGamingAuto(config.gaming);
  if (('lowResource' in (patch || {})) && config.lowResource && brain && brain.unload) brain.unload();   // ahorro: libera Ollama ya
  if ('autoOptimize' in (patch || {}) || 'optimizeMin' in (patch || {})) startAutoOptimize();
  if ('autoCloseDup' in (patch || {}) || 'closeDupMin' in (patch || {})) startAutoDup();
  if ('musicReact' in (patch || {}) || 'noiseReact' in (patch || {})) startAudioSources();
  if ('brain' in (patch || {}) && config.brain) brain.warm();
  return pubConfig();
});
ipcMain.on('open:external', (_e, u) => { if (/^https:\/\//.test(u)) shell.openExternal(u); });
ipcMain.on('open:extension-folder', () => {
  const dir = app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, '..', 'extension');
  shell.openPath(dir);
});

// ---------- Voz: Windows (gratis) o Piper (neuronal, local) ----------
function piperPaths() {
  const dir = path.join(app.getPath('userData'), 'piper');
  const exe = path.join(dir, process.platform === 'win32' ? 'piper.exe' : 'piper');
  let voice = config.piperVoice;
  if (!voice || !fs.existsSync(voice)) {
    try {
      const vdir = fs.existsSync(path.join(dir, 'voices')) ? path.join(dir, 'voices') : dir;
      const f = fs.readdirSync(vdir).find((x) => x.endsWith('.onnx'));
      if (f) voice = path.join(vdir, f);
    } catch {}
  }
  return { dir, exe, voice };
}
function piperReady() { const { exe, voice } = piperPaths(); try { return fs.existsSync(exe) && voice && fs.existsSync(voice); } catch { return false; } }

// ---------- SpeechManager: voz con cancelación real por "generación" ----------
// Cada petición nueva del usuario invalida la voz anterior (TTS A no vuelve a hablar tras pregunta B).
let speechGen = 0;        // generación actual; sube con cada cancelación
let speechProc = null;    // proceso piper.exe en curso (para matarlo al cancelar)
const slog = (ev, extra) => { try { console.log('[Kitsu/Speech]', ev, extra === undefined ? '' : extra); } catch {} };

function cancelSpeech() {
  speechGen++;                                   // invalida cualquier audio/chunk anterior
  slog('SpeechCancelRequested', speechGen);
  if (speechProc) { try { speechProc.kill(); } catch {} speechProc = null; slog('SpeechQueueFlushed', speechGen); }
  speakingUntil = 0;                             // dejó de hablar: vuelve a escuchar ya
  sendBar('bar:stop-speech', speechGen);         // el renderer corta speechSynthesis y el <audio>
}

function speakPiper(text, gen) {
  const { exe, voice, dir } = piperPaths();
  const wav = path.join(app.getPath('temp'), 'kitsu_tts_' + Date.now() + '.wav');
  speechProc = execFile(exe, ['--model', voice, '--output_file', wav], { cwd: dir, windowsHide: true }, (err) => {
    if (speechProc && speechProc.killed) return;
    speechProc = null;
    if (gen !== speechGen) { try { fs.existsSync(wav) && fs.unlinkSync(wav); } catch {} return; }  // sesión obsoleta
    try {
      if (err || !fs.existsSync(wav)) { sendBar('bar:speak', { text, gen }); return; }
      const buf = fs.readFileSync(wav);
      sendBar('bar:play-wav', { gen, buf: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) });
      setTimeout(() => { try { fs.unlinkSync(wav); } catch {} }, 15000);
    } catch { sendBar('bar:speak', { text, gen }); }
  });
  try { speechProc.stdin.write(text.slice(0, 2000)); speechProc.stdin.end(); } catch {}
}

// Punto único para "hablar": elige motor según ajustes y etiqueta con la generación actual.
let speakingUntil = 0;   // filtro de autoeco: hasta cuándo Kitsu está hablando
function speakText(text) {
  if (!config.readAloud || !text) return;
  // estima cuánto durará para no responderse a sí mismo por el micrófono
  speakingUntil = Date.now() + 900 + Math.min(12000, String(text).length * 62);
  const gen = speechGen;
  slog('SpeechSessionStarted', gen);
  if ((config.voiceEngine === 'piper' || config.voiceEngine === 'auto') && piperReady()) { try { speakPiper(text, gen); return; } catch {} }
  sendBar('bar:speak', { text, gen });
}

// ---------- Notificaciones ----------
function notify(title, body, onClick) {
  try {
    if (config.notify && Notification.isSupported()) {
      const n = new Notification({ title, body, icon: path.join(ASSETS, 'icon.png'), silent: false });
      if (onClick) n.on('click', onClick);
      n.show();
    }
  } catch {}
  if (body) sendFox('fox:say', body.length > 110 ? body.slice(0, 108) + '…' : body);
}

// ---------- Funciones v4: tareas, carpetas, mantenimiento, documentos ----------
const ctx = {
  getConfig: () => config,
  saveConfig,
  sendFox: (t) => sendFox('fox:say', t),
  setMood,
  notify,
  askPassword,
  openPath: (p) => shell.openPath(p),
  downloadsDir: () => app.getPath('downloads'),
  desktopDir: () => { try { return app.getPath('desktop'); } catch { return ''; } },
  documentsDir: () => { try { return app.getPath('documents'); } catch { return ''; } },
  prettyFolders: (base, cats) => prettyFolders(base, cats),
  // Enviar a la Papelera de reciclaje (recuperable). true si lo logró.
  trash: (p) => shell.trashItem(p).then(() => true).catch(() => false),
  // Crear un acceso directo (.lnk) a un archivo — para la carpeta "⭐ Recientes".
  makeShortcut: (link, target) => { try { return shell.writeShortcutLink(link, { target }); } catch { return false; } },
  runAction: runTaskAction
};
const watcher = require('./features/watcher')(ctx);
// ---------- Actualizador con ventana propia ----------
let upWin = null;
function openUpdateWindow() {
  if (upWin && !upWin.isDestroyed()) { if (!upWin.isVisible()) upWin.showInactive(); return upWin; }
  const area = screen.getPrimaryDisplay().workArea;
  const W = 500, H = 400;
  upWin = new BrowserWindow({
    width: W, height: H, x: area.x + area.width - W - 16, y: area.y + area.height - H - 16,
    frame: false, transparent: true, resizable: false, show: false, skipTaskbar: false, alwaysOnTop: true, title: 'Kitsu · Actualización',
    webPreferences: { preload: path.join(__dirname, 'tools-preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  upWin.loadFile(path.join(__dirname, 'update.html'));
  upWin.once('ready-to-show', () => upWin.showInactive());   // no roba el foco de lo que estés haciendo
  upWin.on('closed', () => { upWin = null; });
  return upWin;
}
function sendUp(st) { if (upWin && !upWin.isDestroyed()) upWin.webContents.send('up:state', { ...st, auto: config.autoRestartUpdate !== false }); }
const updater = require('./features/updater')({
  notify,
  say: (t) => sendFox('fox:say', t),
  isDev: () => !app.isPackaged,
  version: () => app.getVersion(),
  beforeQuit: () => { app.isQuitting = true; },
  getConfig: () => config,
  saveConfig: () => saveConfig(),
  userData: () => app.getPath('userData'),
  // no reiniciar a la fuerza si estás jugando o el agente del modo proyecto está trabajando
  canAutoRestart: () => !gamingActive && !(project && project.busy && project.busy()),
  onState: (st) => {
    if (st.show || ['downloading', 'ready', 'countdown', 'installing', 'error', 'checking', 'uptodate'].includes(st.phase)) {
      if (!(st.phase === 'downloading' && gamingActive)) openUpdateWindow();
    }
    sendUp(st);
    sendBar('bar:update', st);
  }
});
ipcMain.handle('up:get', () => ({ ...(upPending || updater.getState()), auto: config.autoRestartUpdate !== false }));
ipcMain.on('up:hide', () => { if (upWin && !upWin.isDestroyed()) upWin.close(); });
ipcMain.on('up:install', () => updater.installNow());
ipcMain.on('up:later', () => updater.postpone());
ipcMain.on('up:check', () => updater.check());
ipcMain.on('up:auto', (_e, v) => { config.autoRestartUpdate = !!v; saveConfig(); });
let upPending = null;   // estado "done" tras reiniciar por una actualización
const adblock = require('./features/adblock')({
  extDir: () => (app.isPackaged ? path.join(process.resourcesPath, 'extension') : path.join(__dirname, '..', 'extension')),
  notify,
  sendFox: (t) => sendFox('fox:say', t),
  copy: (t) => { try { clipboard.writeText(t); } catch (e) {} }
});
const transcribe = require('./features/transcribe')({
  getConfig: () => config,
  scriptsDir: () => (app.isPackaged ? path.join(process.resourcesPath, 'python') : path.join(__dirname, '..', 'python')),
  send: (ch, data) => { if (trWin && !trWin.isDestroyed()) trWin.webContents.send(ch, data); },
  notify,
  sendFox: (t) => sendFox('fox:say', t),
  ensureOllama: () => ensureOllama(),
  isGaming: () => gamingActive
});

// ================= Herramientas: Reparar PC · Traductor · Limpieza profunda (Tron) =================
const toolSend = (getWin) => (ch, data) => { const w = getWin(); if (w && !w.isDestroyed()) w.webContents.send(ch, data); };
const repair = require('./features/repair')({ send: toolSend(() => rpWin), notify, say: (t) => sendFox('fox:say', t) });
const translate = require('./features/translate')({
  getConfig: () => config,
  scriptsDir: () => (app.isPackaged ? path.join(process.resourcesPath, 'python') : path.join(__dirname, '..', 'python')),
  send: toolSend(() => tlWin), notify, say: (t) => sendFox('fox:say', t),
  ensureOllama: () => ensureOllama()
});
const tron = require('./features/tron')({ send: toolSend(() => tronWin), notify, say: (t) => sendFox('fox:say', t) });

// ================= Modo Proyecto: IA de programación y trabajo 100 % local (Ollama) =================
let pjWin = null, pjPrefill = '';
const project = require('./features/project')({
  dataDir: app.getPath('userData'),
  send: (ev) => { if (pjWin && !pjWin.isDestroyed()) pjWin.webContents.send('pj:event', ev); },
  getConfig: () => config,
  setConfig: (patch) => { Object.assign(config, patch); saveConfig(); },
  isGaming: () => gamingActive,
  ensureOllama: () => ensureOllama(),
  pickFolder: async () => { const r = await dialog.showOpenDialog(pjWin && !pjWin.isDestroyed() ? pjWin : undefined, { title: 'Elige la carpeta del proyecto', properties: ['openDirectory'] }); return r.canceled ? '' : r.filePaths[0]; },
  pickFiles: async () => { const r = await dialog.showOpenDialog(pjWin && !pjWin.isDestroyed() ? pjWin : undefined, { title: 'Adjuntar archivos', properties: ['openFile', 'multiSelections'] }); return r.canceled ? [] : r.filePaths; },
  openPath: (p) => shell.openPath(p),
  showItem: (p) => shell.showItemInFolder(p),
  openExternal: (u) => shell.openExternal(u),
  beforeShot: async () => { shotHidden = BaseWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.isVisible()); shotHidden.forEach((w) => w.setOpacity(0)); await new Promise((r) => setTimeout(r, 180)); },
  afterShot: async () => { (shotHidden || []).forEach((w) => { try { w.setOpacity(1); } catch (e) {} }); shotHidden = null; },
  saveFile: async (name) => { const r = await dialog.showSaveDialog(pjWin && !pjWin.isDestroyed() ? pjWin : undefined, { title: 'Guardar diseño', defaultPath: path.join(app.getPath('documents'), name), filters: [{ name: 'Página HTML', extensions: ['html'] }] }); return r.canceled ? '' : r.filePath; },
  notify, say: (t) => sendFox('fox:say', t),
  translateFile: (f, lang, o) => translate.translateFile(f, lang, o),
  cancelTranslate: () => { try { translate.cancelAll(); } catch (e) {} },
  freeMemory: (o) => freeMemory(o || {}),
  openStorage: (t) => openStorage(t),
  // Ctrl+V: archivos copiados en el Explorador (CF_HDROP → FileNameW) o una imagen copiada
  readClipboard: () => {
    const { clipboard } = require('electron');
    let files = [];
    try { const raw = clipboard.readBuffer('FileNameW'); if (raw && raw.length) files = raw.toString('ucs2').split('\0').map((s) => s.trim()).filter((s) => s && fs.existsSync(s)); } catch (e) {}
    if (!files.length) { try { const fmt = clipboard.availableFormats(); if (fmt.some((f) => /uri-list/.test(f))) files = clipboard.read('text/uri-list').split(/\r?\n/).filter((u) => /^file:/.test(u)).map((u) => decodeURIComponent(u.replace(/^file:\/\/\/?/, '')).replace(/\//g, '\\')).filter((s) => fs.existsSync(s)); } catch (e) {} }
    if (!files.length && process.platform === 'win32') {
      // CF_HDROP (lo que pone el Explorador con Ctrl+C, aunque no traiga FileNameW): lo lee PowerShell en modo STA
      try { const out = require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Clipboard -Format FileDropList | ForEach-Object { $_.FullName }'], { windowsHide: true, encoding: 'utf8', timeout: 8000 }); files = out.split(/\r?\n/).map((x) => x.trim()).filter((x) => x && fs.existsSync(x)); } catch (e) {}
    }
    if (files.length) return { files };
    const img = clipboard.readImage();
    if (img && !img.isEmpty()) return { image: img.toPNG().toString('base64') };
    return { files: [] };
  },
  pythonExe: () => (config.whisperPython && fs.existsSync(config.whisperPython)) ? config.whisperPython : path.join(require('os').homedir(), 'kitsu-tools', 'wvenv', 'Scripts', 'python.exe')
});
// ================= Asistente de instalación (componentes, discos y requisitos) =================
let suWin = null;
const setup = require('./features/setup')({
  version: () => app.getVersion(), isPackaged: () => app.isPackaged,
  resourcesDir: () => (app.isPackaged ? process.resourcesPath : path.join(__dirname, '..')),
  getConfig: () => config, setConfig: (p) => { Object.assign(config, p); saveConfig(); },
  send: (ev) => { if (suWin && !suWin.isDestroyed()) suWin.webContents.send('su:event', ev); },
  ensureOllama: () => ensureOllama(), ollamaExe: () => ollamaExe(), notify
});
function openSetup() {
  if (suWin && !suWin.isDestroyed()) { focusWin(suWin); return; }
  suWin = toolWindow('setup.html', 'Kitsu · Asistente de instalación', 1080, 820, '#0c0e13');
  suWin.on('closed', () => { suWin = null; });
}
ipcMain.handle('su:call', async (_e, req) => {
  const { method, args } = req || {};
  try {
    if (method === 'check') return { ok: true, data: await setup.check(args || {}) };
    if (method === 'install') return { ok: true, data: await setup.install(String((args || {}).id || ''), args || {}) };
    if (method === 'markSeen') return { ok: true, data: setup.markSeen() };
    throw new Error('Método no permitido');
  } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});
ipcMain.on('su:close', () => { if (suWin && !suWin.isDestroyed()) suWin.close(); });
ipcMain.on('su:minimize', () => { if (suWin && !suWin.isDestroyed()) suWin.minimize(); });

function openProject(task) {
  pjPrefill = task || '';
  if (pjWin && !pjWin.isDestroyed()) { focusWin(pjWin); if (pjPrefill) { pjWin.webContents.send('pj:event', { type: 'prefill', text: pjPrefill }); pjPrefill = ''; } return; }
  pjWin = toolWindow('project.html', 'Kitsu · Modo Proyecto', 1380, 880, '#0c0e13');
  pjWin.setMinimumSize(980, 620);
  pjWin.on('closed', () => { pjWin = null; });
  // Un archivo soltado fuera de la zona de adjuntos nunca debe abrirse dentro de la ventana
  pjWin.webContents.on('will-navigate', (e, url) => { if (!/project\.html/.test(url)) e.preventDefault(); });
  ensureOllama();
}
ipcMain.handle('pj:call', async (_e, req) => {
  const { method, args } = req || {};
  try { return { ok: true, data: await project.call(String(method || ''), args) }; }
  catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});
// Abre el modo Proyecto fuera de la pantalla, comprueba la interfaz y la conexión con Ollama, guarda una captura y sale.
async function runSmoke() {
  const out = path.join(require('os').tmpdir(), 'kitsu-smoke');
  const res = { when: new Date().toISOString(), version: app.getVersion() };
  fs.mkdirSync(out, { recursive: true });
  try {
    res.ollama = await ensureOllama();
    if (process.env.KITSU_SMOKE === 'launcher') {
      openLauncher(); await new Promise((r) => setTimeout(r, 3500));
      res.ui = await lnWin.webContents.executeJavaScript(`({ tiles: document.querySelectorAll('.tile').length, cats: [...document.querySelectorAll('.cat')].map(c => c.innerText), rows: document.querySelectorAll('#panel .row').length, ver: document.querySelector('#ver').innerText, ia: document.querySelector('#olTxt').innerText })`);
      fs.writeFileSync(path.join(out, 'lanzador.png'), (await lnWin.webContents.capturePage()).toPNG());
      res.ok = res.ui.tiles > 5 && res.ui.cats.length >= 6; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'setup') {
      openSetup(); suWin.setPosition(-3000, -3000);
      await new Promise((r) => setTimeout(r, 25000));
      res.ui = await suWin.webContents.executeJavaScript("({ title: document.querySelector('#heroTitle').innerText, comps: [...document.querySelectorAll('.comp')].map(c => c.querySelector('.n').innerText + ' => ' + c.className.replace('comp ', '')), drives: [...document.querySelectorAll('.vol .vh')].map(v => v.innerText.replace(/\\n/g, ' ')) })");
      fs.writeFileSync(path.join(out, 'asistente.png'), (await suWin.webContents.capturePage()).toPNG());
      res.ok = true; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'auto') {
      const r = require('./features/project/router');
      res.routes = {};
      for (const t of ['de qué trata este pdf?', 'busca en internet las novedades de Ollama', 'corrige la prueba que falla en mi proyecto', 'escríbeme un correo para mi jefe', 'qué hay en esta captura']) {
        const att = /pdf/.test(t) ? ['C:\\informe.pdf'] : /captura/.test(t) ? ['C:\\captura.png'] : [];
        const c = r.classify(t, att, { folder: /proyecto/.test(t) ? 'C:\\p' : '' });
        res.routes[t] = c.label + ' · ' + (await project.call('route', { text: t, attachments: att, projectId: '' }).then((x) => x.model + ' (' + x.why + ')').catch((e) => e.message));
      }
      res.ok = true; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    openProject();
    pjWin.setPosition(-3000, -3000);
    await new Promise((r) => setTimeout(r, 9000));
    if (process.env.KITSU_SMOKE === 'tlui') {
      const pdf = path.join(require('os').homedir(), 'Downloads', 'kitsu-libro-prueba.pdf');
      const def = await project.call('ensureDefault');
      await pjWin.webContents.executeJavaScript(`selectProject(${JSON.stringify(def.id)})`); await new Promise((r) => setTimeout(r, 1500));
      await pjWin.webContents.executeJavaScript("document.querySelector('#optBtn').click()"); await new Promise((r) => setTimeout(r, 600));
      fs.writeFileSync(path.join(out, 'compositor-opciones.png'), (await pjWin.webContents.capturePage()).toPNG());
      await pjWin.webContents.executeJavaScript("document.querySelector('#optPop').hidden = true; document.querySelector('#input').value = 'traduce este pdf'; S.attachments = [" + JSON.stringify(pdf) + "]; renderAttach(); sendMsg();");
      const t0 = Date.now(); const samples = [];
      for (let i = 0; i < 18; i++) { await new Promise((r) => setTimeout(r, 10000)); samples.push(await pjWin.webContents.executeJavaScript("(() => { const p = document.querySelector('#tlPct'); return p ? p.innerText + ' | ' + document.querySelector('#tlLbl').innerText + ' | ' + document.querySelector('#tlEta').innerText : '' })()")); }
      res.samples = samples; res.secs = Math.round((Date.now() - t0) / 1000);
      fs.writeFileSync(path.join(out, 'traduciendo.png'), (await pjWin.webContents.capturePage()).toPNG());
      project.call('stop'); await new Promise((r) => setTimeout(r, 4000));
      res.ok = true; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'recycle') {
      openStorage('papelera'); stWin.setPosition(-3000, -3000);
      await new Promise((r) => setTimeout(r, 14000));
      const rb = await storage.recycleList(); res.recycle = { items: rb.items.length, total: (rb.total / 1024 ** 3).toFixed(2) + ' GB', byDrive: Object.fromEntries(Object.entries(rb.byDrive).map(([k, v]) => [k, (v / 1024 ** 3).toFixed(2) + ' GB'])), first: rb.items.slice(0, 3).map((x) => ({ from: x.from, when: x.when, size: x.size })) };
      fs.writeFileSync(path.join(out, 'papelera.png'), (await stWin.webContents.capturePage()).toPNG());
      await stWin.webContents.executeJavaScript("tab('resumen')"); await new Promise((r) => setTimeout(r, 3000));
      fs.writeFileSync(path.join(out, 'papelera-discos.png'), (await stWin.webContents.capturePage()).toPNG());
      res.ok = true; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'ghlogin') {
      await pjWin.webContents.executeJavaScript("switchTab('github')"); await new Promise((r) => setTimeout(r, 5000));
      await pjWin.webContents.executeJavaScript("(() => { const b = document.querySelector('#ghLoginBtn'); if (b) b.click(); return !!b; })()");
      await new Promise((r) => setTimeout(r, 9000));
      res.modal = await pjWin.webContents.executeJavaScript("(() => { const m = document.querySelector('#ghModal'); return m ? { title: m.querySelector('h3').innerText, digits: m.querySelectorAll('.ghcode b').length } : null; })()");
      // tapar el código en la captura
      await pjWin.webContents.executeJavaScript("document.querySelectorAll('.ghcode b').forEach((b) => { b.textContent = '•'; })");
      fs.writeFileSync(path.join(out, 'gh-modal.png'), (await pjWin.webContents.capturePage()).toPNG());
      await project.call('ghLoginCancel');
      res.ok = !!(res.modal && res.modal.digits === 8); fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'stop') {
      const pdf = path.join(require('os').homedir(), 'Downloads', 'kitsu-libro-prueba.pdf');
      const def = await project.call('ensureDefault');
      const r = await project.call('send', { projectId: def.id, text: 'traduce este pdf', mode: 'auto', attachments: [pdf], model: 'auto' });
      res.started = !!r.threadId;
      await new Promise((ok) => setTimeout(ok, 60000));
      const outPdf = path.join(require('os').homedir(), 'Downloads', 'kitsu-libro-prueba [ES].pdf');
      res.partialBeforeStop = fs.existsSync(outPdf);
      const t0 = Date.now(); project.call('stop');
      while (project.busy() && Date.now() - t0 < 15000) await new Promise((ok) => setTimeout(ok, 250));
      res.stopMs = Date.now() - t0; res.busyAfter = project.busy();
      await new Promise((ok) => setTimeout(ok, 1500));
      const th = await project.call('thread', { id: def.id, threadId: r.threadId }).catch(() => null);
      res.lastMsg = th && th.messages ? String(th.messages[th.messages.length - 1].content).slice(0, 300) : '';
      res.ok = !res.busyAfter; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'storage') {
      openStorage(); stWin.setPosition(-3000, -3000);
      await new Promise((r) => setTimeout(r, 4000));
      const shot = async (n) => fs.writeFileSync(path.join(out, n), (await stWin.webContents.capturePage()).toPNG());
      const dl = path.join(require('os').homedir(), 'Downloads');
      lastScan = await storage.scan(dl, {});
      await stWin.webContents.executeJavaScript(`S.root = ${JSON.stringify(dl)}; S.cur = S.root; S.scan = ${JSON.stringify({ ...lastScan, dupCands: undefined })}; renderTree(); renderBig();`);
      await shot('st-1-resumen.png');
      await stWin.webContents.executeJavaScript("tab('basura')"); await new Promise((r) => setTimeout(r, 12000)); await shot('st-2-basura.png');
      res.dups = (await storage.duplicates(lastScan.dupCands)).length;
      await stWin.webContents.executeJavaScript("tab('memoria')"); await new Promise((r) => setTimeout(r, 2500));
      const fr = await freeMemory({}); res.free = { ram: (fr.ramFreed / 1024 ** 3).toFixed(2) + ' GB', vram: (fr.vramFreed / 1024 ** 3).toFixed(2) + ' GB' };
      await stWin.webContents.executeJavaScript("loadMem()"); await new Promise((r) => setTimeout(r, 1500)); await shot('st-3-memoria.png');
      res.scan = { files: lastScan.files, total: (lastScan.total / 1024 ** 3).toFixed(1) + ' GB', ms: lastScan.ms };
      res.ok = true; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'custom') {
      await new Promise((r) => setTimeout(r, 6000));
      const shot = async (n) => fs.writeFileSync(path.join(out, n), (await pjWin.webContents.capturePage()).toPNG());
      res.hw = await pjWin.webContents.executeJavaScript("document.querySelector('#hwMini').innerText");
      await shot('1-normal.png');
      await pjWin.webContents.executeJavaScript("document.querySelector('#brandBtn').click()"); await new Promise((r) => setTimeout(r, 600));
      res.pz = await pjWin.webContents.executeJavaScript("[...document.querySelectorAll('.pzbody h4')].map((h) => h.innerText)");
      await shot('2-personalizar.png');
      await pjWin.webContents.executeJavaScript("(() => { const c = (sel) => document.querySelector(sel) && document.querySelector(sel).click(); c('[data-pz=theme][data-v=light]'); c('[data-pz=bg][data-v=aurora]'); c('[data-ac=blue]'); c('#pzClose'); })()");
      await new Promise((r) => setTimeout(r, 600));
      await pjWin.webContents.executeJavaScript("document.querySelector('#langBtn').click()"); await new Promise((r) => setTimeout(r, 400));
      res.langs = await pjWin.webContents.executeJavaScript("[...document.querySelectorAll('#langPop button')].map((b) => b.innerText).join(' | ')");
      res.attrs = await pjWin.webContents.executeJavaScript("JSON.stringify(document.documentElement.dataset)");
      await shot('3-claro-idiomas.png');
      await pjWin.webContents.executeJavaScript("localStorage.removeItem('kitsu:theme')");
      res.ok = true; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    if (process.env.KITSU_SMOKE === 'attach') {
      // 1) Ctrl+V de una imagen en memoria (como una captura o una imagen copiada del navegador)
      res.paste = await pjWin.webContents.executeJavaScript(`(async () => {
        const c = document.createElement('canvas'); c.width = 120; c.height = 60; const g = c.getContext('2d'); g.fillStyle = '#ff8a3d'; g.fillRect(0, 0, 120, 60); g.fillStyle = '#000'; g.font = '20px sans-serif'; g.fillText('Hello', 20, 38);
        const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
        const dt = new DataTransfer(); dt.items.add(new File([blob], 'image.png', { type: 'image/png' }));
        const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }); document.querySelector('#input').focus(); document.querySelector('#input').dispatchEvent(ev);
        await new Promise((r) => setTimeout(r, 1500));
        return { chips: document.querySelectorAll('#attachRow .att').length, thumbs: document.querySelectorAll('#attachRow .att img').length, names: [...document.querySelectorAll('#attachRow .an')].map((x) => x.innerText) };
      })()`);
      // 2) Soltar un archivo (evento drop en otra zona de la ventana)
      res.drop = await pjWin.webContents.executeJavaScript(`(async () => {
        const dt = new DataTransfer(); dt.items.add(new File(['Hola, esto es un documento de prueba.'], 'notas.txt', { type: 'text/plain' }));
        const tgt = document.querySelector('.side') || document.body;
        tgt.dispatchEvent(new DragEvent('dragenter', { dataTransfer: dt, bubbles: true, cancelable: true }));
        const veil = document.querySelector('#dropVeil').classList.contains('on');
        tgt.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }));
        await new Promise((r) => setTimeout(r, 1500));
        return { veil, chips: document.querySelectorAll('#attachRow .att').length, names: [...document.querySelectorAll('#attachRow .an')].map((x) => x.innerText) };
      })()`);
      // 3) Ctrl+V de un archivo copiado en el Explorador (portapapeles de Windows)
      const pc = await project.call('pasteClipboard'); res.explorer = pc.files ? { files: pc.files } : { image: !!pc.image };
      fs.writeFileSync(path.join(out, 'adjuntos.png'), (await pjWin.webContents.capturePage()).toPNG());
      res.ok = res.paste.thumbs >= 1 && res.drop.chips >= 2; fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2)); app.exit(0); return;
    }
    res.ui = await pjWin.webContents.executeJavaScript(`({ title: document.title, projects: document.querySelectorAll('.pitem').length, models: [...document.querySelectorAll('#modelSel option')].map(o => o.value), hw: document.querySelector('#hwMini').innerText, ollama: document.querySelector('#ollamaState').className, pill: document.querySelector('#runpillText').innerText, errors: document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').innerText })`);
    const img = await pjWin.webContents.capturePage();
    fs.writeFileSync(path.join(out, 'proyecto.png'), img.toPNG());
    res.ok = true;
  } catch (e) { res.ok = false; res.error = String(e && e.stack || e); }
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'resultado.json'), JSON.stringify(res, null, 2));
  app.exit(res.ok ? 0 : 1);
}
ipcMain.on('pj:ready', () => { if (pjPrefill && pjWin && !pjWin.isDestroyed()) { pjWin.webContents.send('pj:event', { type: 'prefill', text: pjPrefill }); pjPrefill = ''; } });
ipcMain.on('pj:close', () => { if (pjWin && !pjWin.isDestroyed()) pjWin.close(); });
ipcMain.on('pj:minimize', () => { if (pjWin && !pjWin.isDestroyed()) pjWin.minimize(); });
ipcMain.on('pj:maximize', () => { if (pjWin && !pjWin.isDestroyed()) { if (pjWin.isMaximized()) pjWin.unmaximize(); else pjWin.maximize(); } });

function toolWindow(file, title, w, h, bg) {
  const win = new BrowserWindow({
    width: w, height: h, minWidth: 640, minHeight: 460, frame: false, resizable: true, show: false,
    backgroundColor: bg || '#1c1a17', title,
    webPreferences: { preload: path.join(__dirname, 'tools-preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  win.loadFile(path.join(__dirname, file));
  win.once('ready-to-show', () => win.show());
  return win;
}
const focusWin = (w) => { if (w.isMinimized()) w.restore(); w.show(); w.focus(); };

let rpPending = '';
function openRepair(fixId) {
  rpPending = fixId || '';
  if (rpWin && !rpWin.isDestroyed()) { focusWin(rpWin); if (rpPending) { rpWin.webContents.send('rp:preselect', rpPending); rpPending = ''; } return; }
  rpWin = toolWindow('repair.html', 'Kitsu · Reparar PC', 900, 640);
  rpWin.on('closed', () => { rpWin = null; });
}
function openTranslate() {
  if (tlWin && !tlWin.isDestroyed()) { focusWin(tlWin); return; }
  tlWin = toolWindow('translate.html', 'Kitsu · Traductor', 920, 640);
  tlWin.once('ready-to-show', () => { ensureOllama(); });
  tlWin.on('closed', () => { tlWin = null; });
}
// ================= Gestor de almacenamiento =================
let stWin = null;
const storage = require('./features/storage');
function openStorage(tabName) {
  if (stWin && !stWin.isDestroyed()) { focusWin(stWin); if (tabName) stWin.webContents.send('st:tab', tabName); return; }
  stWin = toolWindow('storage.html', 'Kitsu · Almacenamiento', 1120, 760, '#0d0f14');
  stWin.on('closed', () => { stWin = null; storage.cancel(); });
  if (tabName) stWin.webContents.once('did-finish-load', () => stWin.webContents.send('st:tab', tabName));
}
let lastScan = null;
ipcMain.on('st:win', (_e, w) => { if (!stWin) return; if (w === 'min') stWin.minimize(); else stWin.close(); });
ipcMain.handle('st:drives', () => storage.drives());
ipcMain.handle('st:pickFolder', async () => { const r = await dialog.showOpenDialog(stWin, { title: 'Elige la carpeta a analizar', properties: ['openDirectory'] }); return r.canceled ? '' : r.filePaths[0]; });
ipcMain.handle('st:scan', async (_e, { root }) => { lastScan = await storage.scan(root, { onProgress: (p) => { if (stWin && !stWin.isDestroyed()) stWin.webContents.send('st:progress', p); } }); const { dupCands, ...rest } = lastScan; return rest; });
ipcMain.handle('st:dups', (_e, o) => storage.duplicates(lastScan ? lastScan.dupCands : [], { includeSystem: !!(o && o.includeSystem), onProgress: (p) => { if (stWin && !stWin.isDestroyed()) stWin.webContents.send('st:dupprog', p); } }));
ipcMain.handle('st:junk', () => storage.junkScan());
ipcMain.handle('st:clean', async (_e, { ids }) => storage.junkClean(Array.isArray(ids) ? ids : []));
ipcMain.handle('st:remove', async (_e, { files }) => storage.remove(Array.isArray(files) ? files : []));
ipcMain.handle('st:reveal', (_e, { file }) => { if (file && fs.existsSync(file)) shell.showItemInFolder(file); return true; });
ipcMain.handle('st:procs', () => storage.processes());
ipcMain.handle('st:recycle', () => storage.recycleList());
ipcMain.handle('st:recycleEmpty', (_e, o) => storage.recycleEmpty(o && o.drive));
ipcMain.handle('st:recycleRestore', (_e, o) => storage.recycleRestore((o && o.items) || []));
ipcMain.handle('st:recycleDelete', (_e, o) => storage.recycleDelete((o && o.items) || []));
ipcMain.handle('st:kill', (_e, { pid }) => storage.killProc(+pid));
ipcMain.handle('st:mem', async () => {
  const os_ = require('os'); let g = null, model = '';
  try { g = (await require('./features/project/hw').nvidiaSmi())[0]; } catch (e) {}
  try { const ps = await fetch(OLLAMA_URL + '/api/ps', { signal: AbortSignal.timeout(2500) }).then((r) => r.json()); model = (ps.models || []).map((m) => m.name).join(', '); } catch (e) {}
  return { ramFree: os_.freemem(), ramTotal: os_.totalmem(), vramUsed: g ? g.vramUsed : 0, vramTotal: g ? g.vramTotal : 0, gpu: g ? g.name : '', model };
});
ipcMain.handle('st:free', (_e, o) => freeMemory({ closeOllama: !!(o && o.closeOllama) }));
ipcMain.handle('st:auto', () => ({ ...(config.storageAuto || {}), closeOllama: config.closeOllamaOnExit !== false }));
ipcMain.handle('st:setAuto', (_e, o) => { config.storageAuto = { ...(config.storageAuto || {}), weekly: !!o.weekly, warn: o.warn !== false }; config.closeOllamaOnExit = o.closeOllama !== false; saveConfig(); return true; });
// Automático: limpieza semanal de basura segura + aviso de poco espacio (revisa cada 6 h)
async function storageAutoTick() {
  const a = config.storageAuto || {};
  try {
    if (a.weekly && (!a.last || Date.now() - a.last > 7 * 864e5) && !gamingActive) {
      const ids = storage.JUNK.filter((j) => j.safe && !j.admin && !j.recycle).map((j) => j.id);
      const r = await storage.junkClean(ids);
      config.storageAuto = { ...a, last: Date.now(), lastFreed: r.freed }; saveConfig();
      if (r.freed > 200 * 1024 ** 2) notify('Kitsu · limpieza semanal', `Liberé ${(r.freed / 1024 ** 3).toFixed(1)} GB de basura (temporales y cachés).`);
    }
    if (a.warn !== false) {
      for (const d of await storage.drives()) if (d.size && d.free / d.size < 0.1 && (!a['warned' + d.letter] || Date.now() - a['warned' + d.letter] > 864e5)) {
        config.storageAuto = { ...(config.storageAuto || {}), ['warned' + d.letter]: Date.now() }; saveConfig();
        notify('Kitsu · poco espacio en ' + d.letter, `Solo quedan ${(d.free / 1024 ** 3).toFixed(1)} GB libres. Abre el gestor de almacenamiento para ver qué ocupa más.`);
      }
    }
  } catch (e) {}
}

function openTron() {
  if (tronWin && !tronWin.isDestroyed()) { focusWin(tronWin); return; }
  tronWin = toolWindow('tron.html', 'Kitsu · Limpieza profunda', 1000, 760, '#070b12');
  tronWin.on('closed', () => { tronWin = null; });
}

ipcMain.handle('rp:list', () => repair.list());
ipcMain.on('rp:ready', () => { if (rpPending && rpWin && !rpWin.isDestroyed()) { rpWin.webContents.send('rp:preselect', rpPending); rpPending = ''; } });
ipcMain.on('rp:run', (_e, id) => repair.run(String(id || '')));
ipcMain.on('rp:diagnose', () => repair.diagnose());
ipcMain.on('rp:open-tron', () => openTron());
ipcMain.on('rp:close', () => { if (rpWin && !rpWin.isDestroyed()) rpWin.close(); });

// Captura la pantalla donde está el cursor (ocultando a Kitsu para que no salga en la foto).
async function captureScreenPng() {
  const { desktopCapturer } = require('electron');
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
  const foxShown = foxWin && !foxWin.isDestroyed() && foxWin.isVisible();
  const tlShown = tlWin && !tlWin.isDestroyed() && tlWin.isVisible();
  if (foxShown) foxWin.hide();
  if (tlShown) tlWin.hide();
  await new Promise((r) => setTimeout(r, 380));
  try {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const src = sources.find((x) => String(x.display_id) === String(d.id)) || sources[0];
    return src ? src.thumbnail.toPNG() : null;
  } finally {
    if (foxShown) foxWin.showInactive();
    if (tlShown) tlWin.show();
  }
}
async function translateScreen(lang) {
  openTranslate();
  try {
    const png = await captureScreenPng();
    if (!png || png.length < 2000) { toolSend(() => tlWin)('tl:note', 'No pude capturar la pantalla'); return; }
    translate.addImage(png, lang || config.translateLang || 'Español', 'captura');
  } catch (e) { toolSend(() => tlWin)('tl:note', 'No pude capturar la pantalla'); }
}
function translateClipboard(lang) {
  const img = clipboard.readImage();
  if (!img || img.isEmpty()) { toolSend(() => tlWin)('tl:note', 'No hay ninguna imagen copiada. Usa Win + Shift + S y vuelve a pulsar.'); return; }
  translate.addImage(img.toPNG(), lang, 'portapapeles', (out) => { try { clipboard.writeImage(nativeImage.createFromPath(out)); toolSend(() => tlWin)('tl:note', 'Imagen traducida copiada al portapapeles'); } catch (e) {} });
}
const rememberLang = (l) => { if (l && config.translateLang !== l) { config.translateLang = String(l).slice(0, 40); saveConfig(); } };

ipcMain.handle('tl:langs', () => translate.langs());
ipcMain.on('tl:add', (_e, d) => { if (!d || !Array.isArray(d.files)) return; rememberLang(d.lang); d.files.slice(0, 200).forEach((f) => { if (typeof f === 'string') translate.add(f, d.lang); }); });
ipcMain.on('tl:pick', async (_e, lang) => {
  const r = await dialog.showOpenDialog(tlWin || undefined, {
    title: 'Elige los archivos a traducir', properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Documentos e imágenes', extensions: ['docx', 'docm', 'pptx', 'pptm', 'xlsx', 'xlsm', 'pdf', 'png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff', 'gif', 'txt', 'md', 'markdown', 'html', 'htm', 'xhtml', 'epub', 'odt', 'ods', 'odp', 'csv', 'tsv', 'json', 'rst', 'srt', 'vtt'] }, { name: 'Todos', extensions: ['*'] }]
  });
  if (r.canceled) return;
  rememberLang(lang);
  r.filePaths.forEach((f) => translate.add(f, lang));
});
ipcMain.on('tl:screenshot', (_e, lang) => { rememberLang(lang); translateScreen(lang); });
ipcMain.on('tl:clipboard', (_e, lang) => { rememberLang(lang); translateClipboard(lang); });
ipcMain.on('tl:text', (_e, d) => { if (d && d.text) { rememberLang(d.lang); translate.text(String(d.text).slice(0, 200000), d.lang); } });
ipcMain.on('tl:cancel', (_e, id) => translate.cancel(Number(id)));
ipcMain.on('tl:open', (_e, f) => { if (typeof f === 'string' && fs.existsSync(f)) shell.openPath(f); });
ipcMain.on('tl:reveal', (_e, f) => { if (typeof f === 'string' && fs.existsSync(f)) shell.showItemInFolder(f); });
ipcMain.on('tl:copy', (_e, t) => { try { clipboard.writeText(String(t || '')); } catch (e) {} });
ipcMain.on('tl:copy-image', (_e, f) => { try { if (typeof f === 'string' && fs.existsSync(f)) clipboard.writeImage(nativeImage.createFromPath(f)); } catch (e) {} });
ipcMain.on('tl:close', () => { if (tlWin && !tlWin.isDestroyed()) tlWin.close(); });

ipcMain.handle('tron:status', () => tron.status());
ipcMain.handle('tron:flags', (_e, o) => tron.flagsFor(o || {}));
ipcMain.on('tron:install', () => tron.install());
ipcMain.on('tron:cancel-install', () => tron.cancelInstall());
ipcMain.on('tron:run', (_e, o) => { try { freeGpuAndEngines(); } catch (e) {} tron.run(o || {}); });
ipcMain.on('tron:detach', () => tron.stopWatching());
ipcMain.on('tron:stop', () => tron.stop());
ipcMain.on('tron:reattach', () => tron.reattach());
ipcMain.on('tron:open-log', () => { const f = tron.logFile(); if (fs.existsSync(f)) shell.openPath(f); else shell.openPath(path.dirname(path.dirname(f))); });
ipcMain.on('tron:close', () => { if (tronWin && !tronWin.isDestroyed()) tronWin.close(); });

// Ventana de Transcripción (audios + audio en vivo del PC con resumen de temas)
function openTranscribe() {
  if (trWin && !trWin.isDestroyed()) { if (trWin.isMinimized()) trWin.restore(); trWin.show(); trWin.focus(); return; }
  trWin = new BrowserWindow({
    width: 860, height: 620, minWidth: 620, minHeight: 440, frame: false, resizable: true,
    alwaysOnTop: false, show: false, backgroundColor: '#1c1a17', title: 'Kitsu · Transcripción',
    webPreferences: { preload: path.join(__dirname, 'transcribe-preload.js'), contextIsolation: true, nodeIntegration: false }
  });
  trWin.loadFile(path.join(__dirname, 'transcribe.html'));
  trWin.once('ready-to-show', () => { trWin.show(); ensureOllama(); if (!transcribe.ready()) trWin.webContents.send('tr:status', { error: 'nostt' }); });
  trWin.on('closed', () => { try { transcribe.stopLive(); } catch (e) {} trWin = null; });
}
// ---- Ollama: arrancarlo si está apagado y usar el modelo que SÍ esté instalado ----
const OLLAMA_URL = 'http://127.0.0.1:11434';
let ollamaStarting = false;
function ollamaExe() {
  const c = [
    path.join(app.getPath('home'), 'AppData', 'Local', 'Programs', 'Ollama', 'ollama.exe'),
    path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Ollama', 'ollama.exe'),
    path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Ollama', 'ollama.exe')
  ];
  for (const p of c) { try { if (p && fs.existsSync(p)) return p; } catch (e) {} }
  return null;
}
async function ollamaUp(ms) {
  try { const r = await fetch(OLLAMA_URL + '/api/tags', { signal: AbortSignal.timeout(ms || 1500) }); return r.ok; } catch (e) { return false; }
}
let ollamaSpawnedByKitsu = false;
// ================= Ajuste de Ollama para este PC (sin bajones ni recargas) =================
let tuning = false;
async function tuneOllama() {
  if (tuning || config.lowResource || config.ollamaTuneOff) return; tuning = true;
  try {
    const T = require('./features/ollama-tune');
    if (!(await ollamaUp())) await ensureOllama();
    const inst = await require('./features/project/models').installed().catch(() => []);
    const names = inst.map((m) => m.name);
    let main = config.mainModel && names.includes(config.mainModel) ? config.mainModel : T.pickMain(names);
    if (main) { config.mainModel = main; config.ollamaModel = main; config.thinkModel = T.pickThink(names, main) || ''; }
    if (!config.agentModel || !names.includes(config.agentModel)) config.agentModel = T.pickAgent(names) || '';
    const info = await require('./features/project/hw').probe().catch(() => null);
    const mm = inst.find((m) => m.name === main);
    const pr = T.profile({ vram: info ? info.vram : 0, ram: require('os').totalmem() }, mm ? mm.size : 6.1 * 1024 ** 3);
    config.ollamaCtx = pr.ctx; config.ollamaKeepAlive = pr.keepAlive; config.ollamaTuneWhy = pr.why; saveConfig();
    process.env.KITSU_NUM_CTX = String(pr.ctx); process.env.KITSU_KEEP_ALIVE = pr.keepAlive; if (main) process.env.KITSU_MAIN_MODEL = main;
    const changed = await T.applyEnv(pr.env);
    if (changed) { await T.restartOllama(ollamaExe()); for (let i = 0; i < 15 && !(await ollamaUp()); i++) await new Promise((r) => setTimeout(r, 1000)); }
    // Precarga: la primera respuesta ya no espera a que el modelo suba a la GPU
    if (main && !gamingActive) fetch(OLLAMA_URL + '/api/generate', { method: 'POST', body: JSON.stringify({ model: main, keep_alive: pr.keepAlive, options: { num_ctx: pr.ctx } }) }).catch(() => {});
    try { console.log('[Kitsu] Ollama ajustado:', main, pr.ctx, pr.env); } catch (e) {}
  } catch (e) {} finally { tuning = false; }
}

async function ensureOllama() {
  if (await ollamaUp()) { resolveOllamaModel(); return true; }
  const exe = ollamaExe();
  if (!exe || ollamaStarting) return false;
  ollamaStarting = true;
  try { require('child_process').spawn(exe, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); ollamaSpawnedByKitsu = true; } catch (e) {}
  for (let i = 0; i < 8; i++) { await new Promise((r) => setTimeout(r, 1000)); if (await ollamaUp()) { ollamaStarting = false; resolveOllamaModel(); return true; } }
  ollamaStarting = false;
  return false;
}
let modelResolved = false;
async function resolveOllamaModel(force) {
  if (modelResolved && !force) return;
  try {
    const r = await fetch(OLLAMA_URL + '/api/tags', { signal: AbortSignal.timeout(2500) });
    const j = await r.json();
    const names = (j.models || []).map((m) => m.name).filter(Boolean);
    if (!names.length) return;
    modelResolved = true;
    if (!names.includes(config.ollamaModel)) {
      const pick = names.find((n) => /(^|:)(0\.5|1|1\.5|2|3|3\.8|4)b/i.test(n))   // prefiere uno ligero
                || names.find((n) => /qwen|llama|phi|gemma|mistral/i.test(n))
                || names[0];
      config.ollamaModel = pick; saveConfig();
      try { console.log('[Kitsu] Ollama modelo ->', pick); } catch (e) {}
    }
  } catch (e) {}
}

// Al cerrar Kitsu: liberar la GPU (whisper + modelo de Ollama). Lo pidió el usuario.
// ================= Liberar VRAM y RAM (botón y al salir) =================
const memNow = async () => {
  let vram = 0; try { const g = await require('./features/project/hw').nvidiaSmi(); if (g[0]) vram = g[0].vramUsed; } catch (e) {}
  return { ramFree: require('os').freemem(), ramTotal: require('os').totalmem(), vramUsed: vram };
};
/** Descarga la IA de la GPU, detiene motores ociosos, vacía cachés de Kitsu y recorta la RAM de los procesos. */
async function freeMemory({ closeOllama = false, deep = true } = {}) {
  const before = await memNow();
  try { const ps = await fetch(OLLAMA_URL + '/api/ps', { signal: AbortSignal.timeout(3000) }).then((r) => r.json()); for (const m of ps.models || []) await fetch(OLLAMA_URL + '/api/generate', { method: 'POST', body: JSON.stringify({ model: m.name, keep_alive: 0 }), signal: AbortSignal.timeout(8000) }).catch(() => {}); } catch (e) {}
  try { if (!(transcribe.isLive && transcribe.isLive())) transcribe.stopLive(); } catch (e) {}
  try { if (!translate.busy()) translate.cancelAll(); } catch (e) {}
  try { const { session } = require('electron'); await session.defaultSession.clearCache(); } catch (e) {}
  for (const w of BaseWindow.getAllWindows()) { try { if (w.webContents) w.webContents.session.clearCache(); } catch (e) {} }
  if (closeOllama) { const { spawnSync } = require('child_process'); for (const img of ['llama-server.exe', 'ollama app.exe', 'ollama.exe']) { try { spawnSync('taskkill', ['/IM', img, '/F'], { windowsHide: true, timeout: 4000 }); } catch (e) {} } }
  if (deep && process.platform === 'win32') {
    // Recorta el «working set» de los procesos de tu usuario: Windows recupera la RAM que no están usando (como Mem Reduct), sin cerrar nada.
    const ps = `Add-Type -Namespace K -Name M -MemberDefinition '[DllImport("psapi.dll")] public static extern bool EmptyWorkingSet(IntPtr h);'; $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name; Get-Process -IncludeUserName -ErrorAction SilentlyContinue | Where-Object { $_.UserName -eq $me } | ForEach-Object { try { [K.M]::EmptyWorkingSet($_.Handle) | Out-Null } catch {} }`;
    await new Promise((r) => require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(ps, 'utf16le').toString('base64')], { windowsHide: true, timeout: 30000 }, () => r()));
  }
  await new Promise((r) => setTimeout(r, 1500));
  const after = await memNow();
  const res = { ramFreed: Math.max(0, after.ramFree - before.ramFree), vramFreed: Math.max(0, before.vramUsed - after.vramUsed), before, after };
  const fmt = (b) => (b / 1024 ** 3).toFixed(1) + ' GB';
  try { notify('Kitsu · memoria liberada', `RAM: +${fmt(res.ramFreed)} libres (${fmt(after.ramFree)} disponibles) · VRAM: −${fmt(res.vramFreed)}${closeOllama ? ' · Ollama cerrado' : ''}`); } catch (e) {}
  return res;
}
ipcMain.handle('ln:free', () => freeMemory({}));

function freeGpuAndEngines() {
  try { transcribe.stopLive(); } catch (e) {}        // mata el proceso de whisper
  try { project.stop(); project.freeMemory(); } catch (e) {}   // detiene el agente y sus comandos
  try { brain.unload && brain.unload(); } catch (e) {} // pide descargar el modelo (best-effort)
  const { spawnSync } = require('child_process');
  const kill = (img) => { try { spawnSync('taskkill', ['/IM', img, '/F'], { windowsHide: true, timeout: 4000 }); } catch (e) {} };
  kill('llama-server.exe');                            // libera YA el modelo de la GPU
  // Al salir: Ollama se cierra con Kitsu (y vuelve a arrancar cuando abras Kitsu). Desactivable en el menú.
  if (config.closeOllamaOnExit !== false) { kill('ollama app.exe'); kill('ollama.exe'); } else if (ollamaSpawnedByKitsu) kill('ollama.exe');
}

ipcMain.on('tr:live-start', () => { ensureOllama(); transcribe.startLive(); });
ipcMain.on('tr:live-stop', () => transcribe.stopLive());
ipcMain.on('tr:summarize', (_e, text) => transcribe.summarizeText(text));
ipcMain.on('tr:close', () => { if (trWin && !trWin.isDestroyed()) trWin.close(); });
ipcMain.on('tr:copy', (_e, text) => { try { clipboard.writeText(text || ''); } catch (e) {} });
ipcMain.on('tr:pick-file', async () => {
  const r = await dialog.showOpenDialog({
    title: 'Elige un audio o vídeo para transcribir',
    filters: [{ name: 'Audio/Vídeo', extensions: ['ogg', 'opus', 'mp3', 'm4a', 'wav', 'aac', 'flac', 'wma', 'mp4', 'mkv', 'webm', 'mov', 'avi'] }, { name: 'Todos', extensions: ['*'] }],
    properties: ['openFile']
  });
  if (!r.canceled && r.filePaths[0]) transcribe.transcribeFile(r.filePaths[0]);
});
ipcMain.on('tr:drop-file', (_e, p) => { if (p && typeof p === 'string') transcribe.transcribeFile(p); });
ipcMain.on('tr:clear', () => { try { transcribe.clearLive(); } catch {} });

const tasks = require('./features/tasks')(ctx);
const maint = require('./features/maint')(ctx);
const docs = require('./features/docs')(ctx);
const office = require('./features/office')({ docsDir: () => app.getPath('documents') });
const sys = require('./features/system')({ picturesDir: () => app.getPath('pictures') });
const memory = require('./features/memory')({ userDataDir: () => app.getPath('userData') });
const dupwin = require('./features/dupwin')((ev, x) => { try { console.log('[Kitsu/DupWin]', ev, x || ''); } catch {} });

// Kitsu Workspace — organizador VISUAL del escritorio (grupos, sin mover archivos)
const desktopOrg = require('./features/desktop/organizer')({
  dataDir: path.join(app.getPath('userData'), 'desktop'),
  assetsDir: ASSETS,
  desktopDir: () => { try { return app.getPath('desktop'); } catch { return ''; } },
  getConfig: () => config,
  setPreset: (p) => { config.deskPreset = p; saveConfig(); },
  setDeskActive: (v) => { config.deskGroups = !!v; saveConfig(); },
  setEmbed: (v) => { config.deskEmbed = !!v; saveConfig(); },
  setAutoApps: (v) => { config.autoApps = !!v; saveConfig(); },
  notify,
  aiClassify: (entries) => brain.classifyApps(entries),   // clasificación dinámica con Ollama
  onChat: (t) => { sendFox('fox:say', t); if (dockOpen()) sendBar('bar:answer', t); }
});

// Voz local de Windows (System.Speech): escucha por palabra clave
const voice = require('./features/voice')({
  // Ayudante de voz nativo (motor moderno WinRT). Empaquetado en resources; en desarrollo, en native/.
  sttPath: () => (app.isPackaged
    ? path.join(process.resourcesPath, 'kitsu-stt', 'kitsu-stt.exe')
    : path.join(__dirname, '..', 'native', 'kitsu-stt', 'out', 'kitsu-stt.exe')),
  lang: () => (config.voiceLang || 'es-ES'),
  onHeard: (text) => handleHeard(text),
  onStatus: (s, extra) => {
    if (s === 'noengine') notify('Kitsu 🎙️', 'Para hablarme necesito el Reconocimiento de voz de Windows. Actívalo o añade el idioma español en Configuración → Hora e idioma → Voz.');
    else if (s === 'nomic') notify('Kitsu 🎙️', 'No encontré micrófono. Conecta uno o elígelo como entrada predeterminada en Windows.');
    else if (s === 'ready') { sendFox('fox:say', '¡Te escucho! Di "Kitsu, ..." 👂'); if (!/^es/i.test(extra || '')) notify('Kitsu 🎙️', `Reconozco en ${extra}. Para español, añade su paquete de voz en Configuración → Voz.`); }
  }
});
function handleHeard(text) {
  if (Date.now() < speakingUntil) return;   // filtro de autoeco: ignora mi propia voz
  const m = String(text).match(/^\s*(kitsu|kitzu|quitsu|ki|hijo|oye kitsu|hey kitsu|escucha kitsu)[\s,:.!¡¿?-]+(.{2,})$/i);
  if (!m) return;
  const cmd = m[2].trim();
  cancelSpeech();               // petición por voz nueva: corta la voz anterior
  setMood('happy'); fox.lastInteraction = Date.now();
  const r = runCommand(cmd);
  if (r.say) sendFox('fox:say', r.say);
  if (!r.done) { setMood('think'); brain.handle(cmd).catch(() => {}).finally(() => setMood('normal')); }
}
function setWake(v) {
  config.wake = !!v; saveConfig();
  if (config.wake) voice.start(); else { voice.stop(); sendFox('fox:say', 'Dejo de escuchar 🤫'); }
  broadcastConfig();
}

// Detección de sonido (salida del sistema y, opcional, micrófono) → Kitsu baila/reacciona
let musicOn = false, lastMusicSay = 0, lastLevelSent = 0, lastMusicOnAt = 0;
let ema = 0, lastLoud = 0;   // nivel suavizado y última vez con sonido
function onAnyPeak(v) {
  if (v < 0) return;
  const now = Date.now();
  if (musicOn) lastMusicOnAt = now;            // para la "gracia" que lo mantiene quieto entre canciones
  ema = ema * 0.82 + v * 0.18;                 // envolvente suave (evita saltos por los golpes)
  if (v > 0.012) lastLoud = now;
  const silent = now - lastLoud > 4000;        // 4 s de silencio real para apagar (no por pausas de la canción)
  if (!musicOn && ema > 0.03 && v > 0.02) setMusic(true);
  else if (musicOn && silent) setMusic(false);
  // nivel suavizado para la INTENSIDAD del baile (no reinicia la animación)
  if (musicOn && now - lastLevelSent > 180) { lastLevelSent = now; sendFox('fox:music-level', { level: ema }); }
}
const audioOut = require('./features/audio')({ flow: 0, onPeak: onAnyPeak });
const audioMic = require('./features/audio')({ flow: 1, onPeak: onAnyPeak });

function setMusic(on) {
  musicOn = on;
  sendFox('fox:music', { on });
  if (on && Date.now() - lastMusicSay > 90000) {
    sendFox('fox:say', ['¡Me encanta esta canción! 🎶', '¡A mover la colita~ 🎵', 'kon kon al ritmo 🎶', '🎧✨'][Math.floor(Math.random() * 4)]);
    lastMusicSay = Date.now();
  }
}
function startAudioSources() {
  if (gamingActive) return;                    // en modo gaming no corren los medidores
  if (config.musicReact) audioOut.start(); else audioOut.stop();
  if (config.noiseReact) audioMic.start(); else audioMic.stop();
  if (!config.musicReact && !config.noiseReact && musicOn) setMusic(false);
}

// ---------- Modo gaming: libera la GPU al jugar ----------
let gamingActive = false, gameHits = 0, gameMiss = 0;
const game = require('./features/game')({
  onFull: (full) => {
    if (full) { gameMiss = 0; if (!gamingActive && ++gameHits >= 2) enterGaming(); }
    else { gameHits = 0; if (gamingActive && ++gameMiss >= 2) exitGaming(); }
  }
});
function enterGaming() {
  if (gamingActive) return;
  gamingActive = true;
  try { voice.stop(); } catch {}
  try { audioOut.stop(); audioMic.stop(); } catch {}
  try { stopSensor(); } catch {}
  try { transcribe.stopLive(); } catch {}   // corta whisper: no come GPU mientras juegas
  try { project.freeMemory(); } catch {}    // el agente se pausa y suelta su modelo de la GPU
  if (musicOn) setMusic(false);
  if (config.brain && brain.unload) brain.unload();
  sendFox('fox:say', '🎮 ¡A jugar! Libero la GPU, aquí sigo contigo.');
  notify('Kitsu 🎮', 'Modo gaming: liberé la IA de la GPU para tu juego. Volverá sola al terminar.');
  if (tray) tray.setContextMenu(buildMenu());
}
function exitGaming() {
  if (!gamingActive) return;
  gamingActive = false;
  // al salir del juego, vuelve a cargar el modelo principal para que responda al instante
  setTimeout(() => { if (!gamingActive && config.mainModel && !config.lowResource) fetch(OLLAMA_URL + '/api/generate', { method: 'POST', body: JSON.stringify({ model: config.mainModel, keep_alive: config.ollamaKeepAlive || '30m', options: { num_ctx: +config.ollamaCtx || 8192 } }) }).catch(() => {}); }, 8000);
  if (config.wake) voice.start();
  if (config.musicReact) audioOut.start();
  if (config.noiseReact) audioMic.start();
  if (config.workMode) startSensor();
  if (config.brain) setTimeout(() => brain.warm(), 1500);
  sendFox('fox:say', '✨ ¡Terminaste de jugar! La IA vuelve a estar lista.');
  notify('Kitsu ✨', 'Volviste del juego: la IA se recarga al usarla.');
  if (tray) tray.setContextMenu(buildMenu());
}
function setGamingAuto(v) {
  config.gaming = !!v; saveConfig();
  if (config.gaming) game.start(); else { game.stop(); if (gamingActive) exitGaming(); }
  broadcastConfig();
}

// Grabación de pantalla (Barra de juegos de Windows, Win+Alt+R)
let recording = false;
function toggleRecord(fromKey) {
  if (process.platform !== 'win32') { sendFox('fox:say', 'La grabación es solo para Windows 😿'); return; }
  sys.recordToggle();
  recording = !recording;
  const msg = recording ? '🔴 Grabando la pantalla…' : '⏹️ Grabación detenida.';
  sendFox('fox:say', msg);
  notify('Kitsu 🦊', recording ? 'Empecé a grabar (Barra de juegos). Alt+F9 para parar.' : 'Paré la grabación. El vídeo está en Vídeos/Capturas.');
}

function takeScreenshot() {
  sendFox('fox:say', '📸 ¡Captura!');
  sys.screenshot((file) => {
    if (file) notify('Kitsu 📸', 'Guardé la captura en Imágenes/Kitsu.', () => shell.showItemInFolder(file));
    else notify('Kitsu', 'No pude tomar la captura 😿');
  });
}

// Cerrar una app (con autorización del usuario)
function closeAppConfirmed(name) {
  const img = sys.imageFor(name);
  const ok = dialog.showMessageBoxSync({ type: 'warning', buttons: ['Cerrar', 'Cancelar'], defaultId: 1, cancelId: 1, noLink: true, title: 'Kitsu — cerrar aplicación', message: `¿Cierro ${name}?`, detail: `Se cerrará el proceso ${img}. Guarda tu trabajo antes.` });
  if (ok !== 0) { sendFox('fox:say', 'Vale, no la cierro 🙂'); return; }
  sys.closeApp(name, (err) => {
    if (err) sendFox('fox:say', `No pude cerrar ${name} (${err.message}) 😿`);
    else { sendFox('fox:say', `¡Cerré ${name}! 👋`); }
  });
}

// Genera un documento (Word/Excel/PPT): el cerebro escribe el contenido y office.js lo formatea.
async function makeDocument(a) {
  const kind = (a.kind || 'word').toLowerCase();
  const topic = a.topic || a.arg || 'documento';
  const font = a.font || 'Times New Roman';
  const title = a.title || topic;
  setMood('think');
  sendFox('fox:say', `Preparando tu ${kind === 'word' ? 'documento' : kind === 'excel' ? 'Excel' : 'presentación'}… ✍️`);
  try {
    if (!brain.plain) throw new Error('Activa el cerebro (IA) para generar documentos.');
    let file;
    if (kind === 'excel') {
      const raw = await brain.plain(`Devuelve SOLO JSON válido, sin texto extra, con esta forma: {"sheets":[{"name":"Hoja1","rows":[["Columna A","Columna B"],["dato","dato"]]}]}. Crea datos útiles para: ${topic}`);
      const data = JSON.parse(raw.replace(/```json|```/gi, '').trim());
      file = office.excel({ title, sheets: data.sheets || [] });
    } else if (kind === 'ppt' || kind === 'powerpoint') {
      const raw = await brain.plain(`Devuelve SOLO JSON válido: {"slides":[{"title":"...","bullets":["...","..."]}]} con 6-8 diapositivas claras sobre: ${topic}`);
      const data = JSON.parse(raw.replace(/```json|```/gi, '').trim());
      file = await office.ppt({ title, slides: data.slides || [] });
    } else {
      const style = /apa/i.test(a.style || '') || /apa/i.test(topic);
      const body = await brain.plain(
        `Escribe en español un artículo académico sobre "${topic}". ` +
        `Estructura con subtítulos usando "## " delante de cada uno: Introducción, 2 o 3 secciones de desarrollo y Conclusión. ` +
        `Al final añade "## Referencias" con 3 a 5 fuentes reales en formato APA (Apellido, N. (Año). Título. Fuente.). ` +
        `Escribe párrafos completos y bien redactados. Devuelve SOLO el texto del artículo.`);
      file = await office.word({ title, topic, author: config.userName || '', body, font, apa: style !== false });
    }
    setMood('normal');
    shell.openPath(file);
    notify('Kitsu 🦊', `¡Listo! Creé y abrí: ${require('path').basename(file)}`, () => shell.showItemInFolder(file));
  } catch (e) {
    setMood('normal');
    notify('Kitsu', `No pude crear el documento (${String(e.message).slice(0, 90)}).`);
  }
}
ctx.makeDocument = makeDocument;
const brain = require('./features/brain')({
  getConfig: () => config,
  isGaming: () => gamingActive,   // en gaming, Ollama libera la GPU al instante
  confirmActions: (actions) => dialog.showMessageBoxSync({ type: 'question', buttons: ['Cancelar', 'Autorizar acciones'], defaultId: 0, cancelId: 0, noLink: true, title: 'Kitsu — autorizar automatización', message: 'El cerebro propone ejecutar estas acciones:', detail: actions.map((a, i) => `${i + 1}. ${a.action}: ${a.topic || a.arg || a.label || ''}`).join('\n').slice(0, 3500) }) === 1,
  runCommand,
  setMood,
  notify,
  reply: (t) => { sendFox('fox:say', t); if (dockOpen()) sendBar('bar:answer', t); speakText(t); if (t.length > 110 && !dockOpen()) notify('Kitsu 🦊', t); },
  answer: (t) => { if (!dockOpen()) showDock(); sendBar('bar:answer', t); sendFox('fox:say', t.length > 80 ? t.slice(0, 78) + '…' : t); speakText(t); },
  getMemory: () => memory.contextText(),
  runMaintenance: (w) => runMaintenance(w),
  organizeNow: () => watcher.organizeNow(),
  setWorkMode: (v) => setWorkMode(v),
  addTask: (t) => { config.tasks = config.tasks || []; config.tasks.push(t); saveConfig(); },
  makeDocument: (a) => makeDocument(a),
  getLocation: () => geoString(),
  media: (k) => sys.media(k),
  screenshot: () => takeScreenshot(),
  record: () => toggleRecord(),
  closeApp: (name) => closeAppConfirmed(name)
});

// Optimizador dinámico de recursos (ajusta Ollama a la RAM del PC).
const resources = require('./features/resources')({
  getConfig: () => config,
  setConfig: (patch) => { Object.assign(config, patch); saveConfig(); broadcastConfig(); },
  unloadBrain: () => { try { brain.unload && brain.unload(); } catch {} },
  isGaming: () => gamingActive,
  say: (t) => sendFox('fox:say', t)
});
function setAutoResource(v) {
  config.autoResource = !!v; saveConfig(); broadcastConfig();
  if (v) { resources.start(); resources.apply(); }
  else { resources.stop(); sendFox('fox:say', 'Dejé de ajustar los recursos solo; mandas tú 🧎'); }
}

// Diseño profesional de carpetas: icono de color por categoría (vía desktop.ini).
const FOLDER_ICON = { 'Imágenes': 'imagenes', 'Documentos': 'documentos', 'Web': 'web', 'Audio': 'audio', 'Vídeos': 'videos', 'Comprimidos': 'comprimidos', 'Programas': 'programas', 'Otros': 'otros' };
function prettyFolders(base, cats) {
  if (process.platform !== 'win32') return;
  const { execFile } = require('child_process');
  const srcDir = path.join(ASSETS, 'folders');
  const iconDir = path.join(app.getPath('userData'), 'folder-icons');
  try { fs.mkdirSync(iconDir, { recursive: true }); } catch {}
  for (const cat of cats) {
    const key = FOLDER_ICON[cat]; if (!key) continue;
    const folder = path.join(base, cat);
    try { if (!fs.existsSync(folder)) continue; } catch { continue; }
    const icoRt = path.join(iconDir, key + '.ico');
    try { if (!fs.existsSync(icoRt)) fs.copyFileSync(path.join(srcDir, key + '.ico'), icoRt); } catch { continue; }
    const ini = path.join(folder, 'desktop.ini');
    const content = '[.ShellClassInfo]\r\nIconResource=' + icoRt + ',0\r\nIconFile=' + icoRt + '\r\nIconIndex=0\r\nConfirmFileOp=0\r\n[ViewState]\r\nMode=\r\nVid=\r\nFolderType=Generic\r\n';
    try {
      execFile('attrib', ['-h', '-s', '-r', ini], { windowsHide: true }, () => {
        try { fs.writeFileSync(ini, content, 'utf8'); } catch { return; }
        execFile('attrib', ['+h', '+s', ini], { windowsHide: true }, () => {});
        execFile('attrib', ['+r', folder], { windowsHide: true }, () => {});
      });
    } catch {}
  }
}

function runTaskAction(action, arg) {
  switch (action) {
    case 'open': runCommand('abre ' + arg); break;
    case 'search': runCommand('busca ' + arg); break;
    case 'say': sendFox('fox:say', arg || '¡Hola! 🦊'); break;
    case 'ask': askKitsu(arg); break;
    case 'clean': maint.clean(24, (r) => notify('Kitsu — limpieza', `Liberé ${r.human} (${r.removed} elementos) 🧹`)); break;
    case 'diag': maint.diagnostics().then((d) => notify('Kitsu — diagnóstico', d.text)); break;
    case 'optimize': maint.optimize((r) => notify('Kitsu — optimización', r.text || 'Listo ✨')); break;
    case 'organize': watcher.organizeNow(); break;
  }
}

async function runMaintenance(which) {
  if (which === 'diag') {
    sendFox('fox:say', 'Revisando tu PC… 🔍'); setMood('think');
    const d = await maint.diagnostics(); setMood('normal');
    dialog.showMessageBox({ type: 'info', title: 'Kitsu — diagnóstico', message: 'Estado de tu PC', detail: d.text, buttons: ['Cerrar'] });
    sendBar('bar:note', d.text.replace(/\n/g, '  ·  '));
    return;
  }
  if (which === 'clean') {
    const d = await maint.diagnostics();
    const ok = dialog.showMessageBoxSync({
      type: 'question', buttons: ['Limpiar', 'Cancelar'], defaultId: 0, cancelId: 1,
      title: 'Kitsu — limpiar temporales',
      message: `Voy a borrar archivos temporales con más de 24 h.`,
      detail: `${d.tempCount} archivos (${maint.human(d.tempSize)}).\nSolo toco carpetas Temp del usuario; nunca el sistema ni tus documentos.`
    });
    if (ok !== 0) return;
    sendFox('fox:say', 'Limpiando temporales… 🧹'); setMood('think');
    maint.clean(24, (r) => { setMood('normal'); notify('Kitsu — limpieza', `¡Listo! Liberé ${r.human} (${r.removed} elementos) ✨`); });
  }
  if (which === 'optimize') {
    sendFox('fox:say', 'Optimizando tu PC… ⚡'); setMood('think');
    maint.optimize((r) => {
      setMood('normal');
      notify('Kitsu — optimización', r.text || 'Listo ✨');
      if (r.text) sendBar('bar:note', r.text.replace(/\n/g, '  ·  '));
    });
  }
  if (which === 'desktop') {
    // NUEVO: abre Kitsu Workspace (organización VISUAL en grupos; no mueve archivos).
    desktopOrg.open();
    try {
      const p = desktopOrg.plan({ preset: config.deskPreset });
      const n = p.groups.reduce((a, g) => a + g.items.length, 0), gs = p.groups.length;
      const msg = `Abrí Kitsu Workspace. Encontré ${n} elementos y preparé ${gs} grupos sin mover ni borrar nada. Mira la vista previa y pulsa Aplicar. 🗂️`;
      sendFox('fox:say', msg); if (dockOpen()) sendBar('bar:answer', msg);
    } catch {}
  }
  if (which === 'desktop-move') {
    // Acción EXPLÍCITA y distinta: mover físicamente los archivos sueltos a carpetas.
    const ok = dialog.showMessageBoxSync({
      type: 'question', buttons: ['Mover', 'Cancelar'], defaultId: 1, cancelId: 1,
      title: 'Kitsu — mover archivos del Escritorio',
      message: 'Esto SÍ mueve físicamente los archivos sueltos del Escritorio a carpetas por tipo.',
      detail: 'Dejo tus accesos directos. Los repetidos van a la Papelera (recuperables). Es distinto a organizar en grupos de Kitsu (que no mueve nada).'
    });
    if (ok !== 0) return;
    setMood('think');
    watcher.organizeDesktop(() => setMood('normal'));
  }
  if (which === 'documents') {
    const ok = dialog.showMessageBoxSync({
      type: 'question', buttons: ['Ordenar', 'Cancelar'], defaultId: 0, cancelId: 1,
      title: 'Kitsu — ordenar Documentos',
      message: 'Voy a ordenar los archivos SUELTOS de tu carpeta Documentos por tipo.',
      detail: 'No toco tus subcarpetas, solo los archivos sueltos. Los repetidos van a la Papelera (recuperables). Las carpetas quedan con icono de color.'
    });
    if (ok !== 0) return;
    setMood('think');
    watcher.organizeDocuments(() => setMood('normal'));
  }
}

// Resumir un documento con el cerebro local (Ollama)
async function summarizeWithOllama(file) {
  const name = path.basename(file);
  setMood('think');
  sendFox('fox:say', `Leyendo "${name.length > 24 ? name.slice(0, 22) + '…' : name}"… 📖`);
  try {
    const text = (await docs.extractText(file)).trim();
    if (!text) { setMood('normal'); notify('Kitsu', 'Ese documento no tiene texto que pueda leer 😿'); return; }
    const r = await brain.plain(`Resume en español el documento "${name}". Da los puntos clave y, si aplica, cifras o conclusiones. Sé claro y breve.\n\n"""\n${text.slice(0, 7000)}\n"""`);
    setMood('normal');
    if (r) { sendFox('fox:say', r.slice(0, 110) + (r.length > 110 ? '…' : '')); speakText(r); notify('Kitsu — resumen 📖', r); }
  } catch (e) {
    setMood('normal');
    notify('Kitsu', `No pude resumir "${name}" con Ollama (${String(e.message).slice(0, 80)}). ¿Está Ollama abierto?`);
  }
}

// Arrastrar documentos/comprimidos sobre el zorro
ipcMain.on('files:dropped', (_e, paths) => {
  for (const p of (paths || [])) {
    const ext = path.extname(p).toLowerCase();
    if (['.zip', '.rar', '.7z', '.tar', '.gz', '.tgz'].includes(ext)) {
      watcher.extractExternal(p);
    } else if (docs.SUPPORTED.has(ext)) {
      summarizeWithOllama(p);   // siempre con la IA local (Ollama)
    } else {
      sendFox('fox:say', 'No sé qué hacer con ese archivo 😿 (suéltame PDF, Word, Excel o un comprimido)');
    }
  }
});

// Tareas / ajustes v4 desde la ventana
ipcMain.handle('tasks:get', () => config.tasks || []);
ipcMain.handle('tasks:save', (_e, list) => { config.tasks = Array.isArray(list) ? list.slice(0, 50) : []; saveConfig(); return config.tasks; });
ipcMain.on('maint:run', (_e, which) => runMaintenance(which));
ipcMain.handle('piper:info', () => { const { dir, voice } = piperPaths(); return { ready: piperReady(), dir, voice: voice || '' }; });
ipcMain.on('piper:folder', () => { const { dir } = piperPaths(); try { fs.mkdirSync(path.join(dir, 'voices'), { recursive: true }); } catch {} shell.openPath(dir); });
ipcMain.handle('piper:pick', async () => {
  const r = await dialog.showOpenDialog({ title: 'Elige la voz de Piper (.onnx)', filters: [{ name: 'Voz Piper', extensions: ['onnx'] }], properties: ['openFile'] });
  if (r.canceled || !r.filePaths[0]) return null;
  config.piperVoice = r.filePaths[0]; saveConfig(); broadcastConfig();
  return config.piperVoice;
});
ipcMain.handle('gemini:test', async () => { const r = await brain.test(); return r; });
ipcMain.handle('gemini:models', async () => brain.listModels());
ipcMain.on('brain:reset', () => brain.reset());
ipcMain.on('watch:undo', () => watcher.undoLast());
ipcMain.on('watch:now', () => watcher.organizeNow());
ipcMain.handle('watch:pick', async () => {
  const r = await dialog.showOpenDialog({ properties: ['openDirectory'], title: 'Carpeta a vigilar' });
  if (r.canceled || !r.filePaths[0]) return null;
  config.watchDir = r.filePaths[0]; saveConfig(); broadcastConfig();
  if (config.watch) { watcher.stop(); watcher.start(); }
  return config.watchDir;
});

// ---------- Arranque ----------
app.on('second-instance', showDock);

app.whenReady().then(() => {
  loadConfig();
  if (process.env.KITSU_SMOKE) { runSmoke(); return; }
  if (process.platform === 'win32') app.setAppUserModelId('com.rogerflorez.kitsu');
  // Permitir micrófono (para comandos hablados) en nuestras propias ventanas
  const { session } = require('electron');
  const allowMedia = (perm, cb) => cb(perm === 'media' || perm === 'audioCapture');
  session.defaultSession.setPermissionRequestHandler((_wc, perm, cb) => allowMedia(perm, cb));
  createFoxWindow();
  createDock();
  createTray();
  startBridge();
  globalShortcut.register('CommandOrControl+Shift+K', toggleDock);
  // Pulsar para hablar (estilo Mark-LVI): Ctrl+Espacio enciende/apaga la escucha
  try { globalShortcut.register('CommandOrControl+Space', () => { if (config.wake) { setWake(false); } else { setWake(true); sendFox('fox:say', jarvisLine()); } }); } catch {}
  globalShortcut.register('CommandOrControl+Shift+L', () => askKitsu(clipboard.readText()));
  globalShortcut.register('Alt+F9', () => toggleRecord(true));
  globalShortcut.register('CommandOrControl+Shift+S', takeScreenshot);
  setInterval(tick, 16);   // ~60 fps; el movimiento es por delta-time, así que se ve fluido en cualquier monitor
  setInterval(lifeTick, 20000);
  setInterval(awareTick, 15000);
  setInterval(workTick, 1000);
  setInterval(() => tasks.tick(), 15000);
  setTimeout(lifeTick, 3000);
  fetchGeo(); setInterval(fetchGeo, 30 * 60 * 1000);
  if (config.workMode) startSensor();
  if (config.watch) watcher.start();
  try { resources.start(); } catch {}   // ajusta Ollama a la RAM del PC y vigila la memoria
  setTimeout(() => { ensureOllama(); }, 1500);   // enciende Ollama y detecta el modelo instalado
  setTimeout(() => { try { if (setup.shouldOpen()) openSetup(); } catch (e) {} }, 2500);   // tras instalar o actualizar: asistente
  if (config.brain) setTimeout(() => brain.warm(), 3500);
  config.langEff = require('./features/lang').resolve(config.lang, app.getLocale());
  if (config.ollamaCtx) { process.env.KITSU_NUM_CTX = String(config.ollamaCtx); process.env.KITSU_KEEP_ALIVE = config.ollamaKeepAlive || '30m'; if (config.mainModel) process.env.KITSU_MAIN_MODEL = config.mainModel; }
  setTimeout(() => tuneOllama(), 6000);
  setTimeout(storageAutoTick, 90000); setInterval(storageAutoTick, 6 * 3600e3);
  if (config.wake) voice.start();
  startAudioSources();
  if (config.gaming) game.start();
  startAutoOptimize();
  startAutoDup();
  // Recrear los grupos de Kitsu Workspace donde estaban (si el usuario los activó)
  if (config.deskGroups !== false) setTimeout(() => { try { desktopOrg.restore(); } catch {} }, 1500);
  // Buscar actualizaciones desde GitHub (al arrancar y cada 6 h). Solo en la versión instalada.
  if (config.autoUpdate !== false) {
    // ¿venimos de una actualización? -> tarjeta "¡Kitsu actualizado!" con novedades
    try { const ju = updater.justUpdated(); if (ju) { upPending = { phase: 'done', version: ju.to, from: ju.from, notes: ju.notes, took: ju.took, current: ju.to }; setTimeout(() => { openUpdateWindow(); setTimeout(() => sendUp(upPending), 600); setTimeout(() => { upPending = null; }, 5000); }, 2500); } } catch {}
    setTimeout(() => { try { updater.checkSilent(); } catch {} }, 8000);
    // revisa GitHub cada 30 min: lo que se publique llega solo, por partes (descarga diferencial)
    setInterval(() => { if (config.autoUpdate !== false) { try { updater.checkSilent(); } catch {} } }, 30 * 60 * 1000);
  }
});

// Cerrar ventanas de navegador repetidas (manual, con confirmación; nunca con audio sonando).
function cleanDupNow() {
  if (process.platform !== 'win32') { sendFox('fox:say', 'Esto es solo para Windows 😿'); return; }
  dupwin.scan((dups) => {
    const total = dups.reduce((a, d) => a + d.close.length, 0);
    if (!total) { sendFox('fox:say', 'No vi ventanas repetidas 🧐'); if (dockOpen()) sendBar('bar:answer', 'No encontré ventanas de navegador repetidas.'); return; }
    const ok = dialog.showMessageBoxSync({
      type: 'question', buttons: ['Cerrar ' + total, 'Cancelar'], defaultId: 1, cancelId: 1,
      title: 'Kitsu — ventanas repetidas',
      message: `Encontré ${total} ventana(s) de navegador repetida(s) (mismo título).`,
      detail: 'Dejo una de cada grupo. Las cierro como si pulsaras la ✕ (si hay algo sin guardar, el navegador te preguntará). No cierro nada si hay audio/vídeo sonando.'
    });
    if (ok !== 0) return;
    dupwin.clean(musicOn, (r) => {
      const msg = r.skippedAudio ? 'Hay audio sonando; no cierro nada para no cortar un vídeo 🎧' : `Cerré ${r.closed} ventana(s) repetida(s) 🧹`;
      sendFox('fox:say', msg); if (dockOpen()) sendBar('bar:answer', msg);
    });
  });
}

// Auto-cierre de duplicados (opt-in): nunca con audio ni jugando.
let dupTimer = null;
function startAutoDup() {
  if (dupTimer) { clearInterval(dupTimer); dupTimer = null; }
  if (!config.autoCloseDup || process.platform !== 'win32') return;
  const mins = Math.max(2, Math.min(120, config.closeDupMin || 5));
  dupTimer = setInterval(() => { if (gamingActive) return; dupwin.clean(musicOn, (r) => { if (r.closed) notify('Kitsu', `Cerré ${r.closed} ventana(s) de navegador repetida(s) 🧹`); }); }, mins * 60 * 1000);
}

// Optimización automática y suave (solo RAM inactiva + DNS; nada destructivo).
let autoOptTimer = null;
function startAutoOptimize() {
  if (autoOptTimer) { clearInterval(autoOptTimer); autoOptTimer = null; }
  if (!config.autoOptimize) return;
  const mins = Math.max(15, Math.min(720, config.optimizeMin || 60));
  autoOptTimer = setInterval(() => {
    // No optimizar mientras juega (para no causar micro-tirones en el juego).
    if (gamingActive) return;
    maint.optimize(() => {});
  }, mins * 60 * 1000);
}

app.on('will-quit', () => { globalShortcut.unregisterAll(); stopSensor(); voice.stop(); audioOut.stop(); audioMic.stop(); game.stop(); if (config.freeOnQuit !== false) { try { translate.cancelAll(); } catch (e) {} try { freeGpuAndEngines(); } catch (e) {} } try { desktopOrg.emergencyRestore(); } catch {} });
app.on('window-all-closed', () => { /* sigue vivo en la bandeja */ });
process.on('uncaughtException', (err) => { try { dialog.showErrorBox('Kitsu tuvo un problemita', String(err && err.stack || err)); } catch {} });
