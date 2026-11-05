// DesktopOrganizerController — "Kitsu Workspace" (estabilizado).
// Modos: NATIVE (Windows muestra sus iconos) / KITSU ORGANIZED (grupos de Kitsu; iconos nativos ocultos).
// Estados transaccionales: Current (aplicado) · Preview (en memoria, NO persiste) · Applied (persistido).
// NUNCA mueve/borra archivos. Reversible siempre. Nunca deja al usuario sin iconos.
const fs = require('fs');
const path = require('path');
const { BrowserWindow, screen, ipcMain, shell } = require('electron');

const scanner = require('./scan');
const { classify, validateUniqueMembership, categoryOf, appKey } = require('./classify');
const { planLayout, preferredSize } = require('./planner');
const createHost = require('./host');
const apps = require('./apps');
const createMonitor = require('./monitor');

module.exports = function createOrganizer(ctx) {
  const DIR = ctx.dataDir;
  try { fs.mkdirSync(DIR, { recursive: true }); } catch {}
  const F = {
    groups: path.join(DIR, 'groups.json'),
    overrides: path.join(DIR, 'overrides.json'),
    learned: path.join(DIR, 'learned.json'),
    history: path.join(DIR, 'history.json'),
    nativestate: path.join(DIR, 'nativestate.json')
  };
  const dlog = (ev, x) => { try { console.log('[Kitsu/Desktop]', ev, x === undefined ? '' : x); } catch {} };

  // WindowsDesktopHost (oculta/muestra iconos nativos; reaquiere handles en cada llamada).
  const nativeHost = createHost(dlog);
  const hostAvailable = process.platform === 'win32';
  const hideNativeIcons = () => new Promise((r) => nativeHost.hideIcons((res) => r(res)));
  const showNativeIcons = () => new Promise((r) => nativeHost.showIcons((res) => r(res)));

  let orgWin = null;
  const groupWins = new Map();
  let items = [];            // último escaneo del ESCRITORIO (con targets resueltos)
  let lastPlan = null;       // PREVIEW en memoria (no persiste)
  let lastAuto = null;       // última auto-asignación (para Deshacer desde la notificación)

  // Monitor de apps INSTALADAS (Menú Inicio + registro): detecta instalaciones nuevas en vivo.
  const monitor = createMonitor({
    dataFile: path.join(DIR, 'knownapps.json'),
    scan: (cb) => apps.scanInstalled(cb),
    onChanges: (added, removed) => handleAppChanges(added, removed),
    log: dlog
  });

  // ---------- persistencia ----------
  const readJSON = (p, def) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return def; } };
  const writeJSON = (p, o) => { try { fs.writeFileSync(p, JSON.stringify(o, null, 2)); return true; } catch { return false; } };
  const loadGroups = () => { const d = readJSON(F.groups, null); return d && Array.isArray(d.groups) ? d : { version: 1, active: false, hideNative: true, locked: false, groups: [] }; };
  const saveGroups = (g) => writeJSON(F.groups, g);
  const loadOverrides = () => readJSON(F.overrides, {});
  const saveOverrides = (o) => writeJSON(F.overrides, o);
  const loadLearned = () => readJSON(F.learned, {});
  const saveLearned = (o) => writeJSON(F.learned, o);

  // ---------- Clasificación dinámica con Ollama (solo lo que las reglas no saben) ----------
  // Pregunta a la IA local por los items que caen en "Aplicaciones"/"Otros" y recuerda el resultado.
  async function aiRefine() {
    if (!ctx.aiClassify) return;
    const cfg = ctx.getConfig ? ctx.getConfig() : {};
    if (!cfg.brain || cfg.deskAI === false) return;
    const learned = loadLearned();
    const pending = [];
    for (const it of items) {
      const k = appKey(it);
      if (learned[k]) continue;                      // ya aprendido
      const c = categoryOf(it);
      if (c === 'Aplicaciones' || c === 'Otros') {   // solo lo incierto
        const base = it.target ? it.target.slice(Math.max(it.target.lastIndexOf('\\'), it.target.lastIndexOf('/')) + 1) : '';
        pending.push({ key: k, text: (it.displayName || it.fileName) + (base ? ' (' + base + ')' : '') });
      }
    }
    if (!pending.length) return;
    try {
      const timeout = new Promise((res) => setTimeout(() => res(null), 12000));   // no congelar si Ollama tarda
      const res = await Promise.race([ctx.aiClassify(pending.slice(0, 30)), timeout]);   // { key: categoría }
      if (!res) { dlog('DesktopAIClassifyTimeout'); return; }
      let changed = false;
      for (const [k, cat] of Object.entries(res || {})) { if (cat && learned[k] !== cat) { learned[k] = cat; changed = true; } }
      if (changed) { saveLearned(learned); dlog('DesktopAIClassified', Object.keys(res).length); }
    } catch (e) { dlog('DesktopAIClassifyFailed', String(e.message || e).slice(0, 60)); }
  }

  function workArea() {
    try { const d = screen.getPrimaryDisplay(); return { ...d.workArea, id: String(d.id), scale: d.scaleFactor || 1 }; }
    catch { return { x: 0, y: 0, width: 1920, height: 1040, id: '0', scale: 1 }; }
  }

  // ---------- iconos reales ----------
  // Un .lnk da un icono GENÉRICO; el icono real está en el IconLocation del acceso directo
  // o en el .exe de destino. Probamos en ese orden y caemos al propio archivo.
  const iconCache = new Map();   // clave -> dataURL
  async function tryIcon(p) {
    try { const { app } = require('electron'); const img = await app.getFileIcon(p, { size: 'large' }); if (img && !img.isEmpty()) return img.toDataURL(); } catch {}
    return '';
  }
  async function iconFor(item) {
    const key = (item.iconLocation || '') + '|' + (item.target || '') + '|' + (item.path || '');
    if (iconCache.has(key)) return iconCache.get(key);
    const cands = [];
    // 1) IconLocation del acceso directo: "ruta,indice" → usamos la ruta si es .exe/.ico/.dll
    if (item.iconLocation) { const ipath = item.iconLocation.split(',')[0].trim(); if (ipath && /\.(ico|exe|dll)$/i.test(ipath)) cands.push(ipath); }
    // 2) destino .exe del acceso directo
    if (item.target && /\.exe$/i.test(item.target)) cands.push(item.target);
    // 3) el propio archivo (carpetas, documentos, imágenes…)
    cands.push(item.path);
    let dataUrl = '';
    for (const c of cands) { dataUrl = await tryIcon(c); if (dataUrl) break; }
    iconCache.set(key, dataUrl);
    return dataUrl;
  }
  async function withIcons(list) { const out = []; for (const it of list) out.push({ ...it, icon: await iconFor(it) }); return out; }
  // Rellena target/iconLocation de accesos directos persistidos que aún no lo tengan (layouts viejos).
  function enrichTargets(list) {
    return new Promise((res) => {
      const need = list.filter((it) => it.extension === '.lnk' && !it.target);
      if (!need.length) return res(list);
      try { scanner.resolveShortcuts(list, () => res(list)); } catch { res(list); }
    });
  }

  // ---------- Analizar (scan + resolver destinos de los .lnk/.url) ----------
  async function doScan() {
    items = scanner.scan(ctx.desktopDir());
    dlog('DesktopItemsDetected', items.length);
    // .url (texto): leer URL= y IconFile= (los accesos de Steam/juegos guardan su .ico ahí)
    for (const it of items) if (it.extension === '.url') {
      try {
        const txt = fs.readFileSync(it.path, 'utf8');
        const u = txt.match(/URL=(.+)/i); if (u) it.target = u[1].trim();
        const ic = txt.match(/IconFile=(.+)/i); if (ic) it.iconLocation = ic[1].trim();
      } catch {}
    }
    // .lnk: resolver el destino (TargetPath) con WScript.Shell; rellena it.target en el sitio.
    await new Promise((res) => { try { scanner.resolveShortcuts(items, () => res()); } catch { res(); } });
    return items;
  }

  // ---------- Planear (PREVIEW; no persiste) ----------
  function buildPlan(opts) {
    opts = opts || {};
    if (!items.length) items = scanner.scan(ctx.desktopDir());   // scan rápido (sin resolver targets) si hace falta
    const overrides = loadOverrides();
    const learned = loadLearned();
    const { groups } = classify(items, overrides, { learned });
    if (!validateUniqueMembership(groups)) dlog('WARN', 'membership-not-unique');
    const area = workArea();
    const placed = planLayout(groups, area, { preset: opts.preset || 'equilibrado' });
    const byId = {}; for (const it of items) byId[it.id] = it;
    const existing = {}; for (const g of loadGroups().groups) existing[g.name] = g;
    lastPlan = {
      version: 1, createdAt: Date.now(), area,
      groups: placed.map((p) => {
        const prev = existing[p.name];
        return {
          id: prev ? prev.id : 'g' + Math.random().toString(36).slice(2, 9),
          name: p.name,
          x: prev ? prev.x : p.x, y: prev ? prev.y : p.y,
          width: prev ? prev.width : p.width, height: prev ? prev.height : p.height,
          monitorId: area.id, dpi: area.scale,
          collapsed: prev ? !!prev.collapsed : false, locked: prev ? !!prev.locked : false, hidden: false,
          items: p.items.map((id) => { const it = byId[id]; return { id, path: it.path, displayName: it.displayName, itemType: it.itemType, extension: it.extension, source: it.source, target: it.target || '', iconLocation: it.iconLocation || '' }; })
        };
      })
    };
    dlog('DesktopPlanCreated', lastPlan.groups.length);
    return lastPlan;
  }

  // ---------- Aplicar (persiste + crea grupos; NO mueve archivos) ----------
  function snapshot() {
    const h = readJSON(F.history, { stack: [] });
    h.stack.push({ at: Date.now(), groups: loadGroups().groups, overrides: loadOverrides() });
    if (h.stack.length > 25) h.stack = h.stack.slice(-25);
    writeJSON(F.history, h);
  }
  function apply() {
    if (!lastPlan) buildPlan();
    snapshot();
    const cur = loadGroups();
    const data = { version: 1, active: true, hideNative: cur.hideNative !== false, locked: !!cur.locked, groups: lastPlan.groups };
    saveGroups(data);
    ctx.setDeskActive && ctx.setDeskActive(true);
    renderGroups();
    applyNativeIconState();
    startAppMonitor();
    dlog('DesktopLayoutApplied', data.groups.length);
    return { applied: data.groups.length };
  }
  function undo() {
    const h = readJSON(F.history, { stack: [] });
    const prev = h.stack.pop(); writeJSON(F.history, h);
    if (!prev) return { undone: false };
    const cur = loadGroups();
    saveGroups({ version: 1, active: cur.active, hideNative: cur.hideNative, locked: cur.locked, groups: prev.groups });
    if (prev.overrides) saveOverrides(prev.overrides);
    renderGroups();
    return { undone: true, groups: prev.groups.length };
  }

  // ---------- Modos ----------
  function setActive(v) {
    const d = loadGroups(); d.active = !!v; saveGroups(d);
    ctx.setDeskActive && ctx.setDeskActive(!!v);
    if (v) { renderGroups(); applyNativeIconState(); startAppMonitor(); }
    else { closeAllGroupWins(); showNativeIcons().then(() => markNative(false)); stopAppMonitor(); }
    dlog(v ? 'DesktopEnabled' : 'DesktopDisabled');
  }
  function setHideNative(v) { const d = loadGroups(); d.hideNative = !!v; saveGroups(d); applyNativeIconState(); }
  function setEmbed(v) { if (ctx.setEmbed) ctx.setEmbed(!!v); if (loadGroups().active) { closeAllGroupWins(); renderGroups(); } dlog(v ? 'DesktopEmbedOn' : 'DesktopEmbedOff'); }
  function setLocked(v) { const d = loadGroups(); d.locked = !!v; for (const g of d.groups) g.locked = !!v; saveGroups(d); for (const [id, w] of groupWins) if (!w.isDestroyed()) w.setResizable(!v); }

  const markNative = (hidden) => writeJSON(F.nativestate, { hiddenByKitsu: !!hidden, at: Date.now() });
  function applyNativeIconState() {
    const d = loadGroups();
    if (d.active && d.hideNative) { hideNativeIcons().then((r) => { if (r && r.ok) { markNative(true); dlog('NativeIconsHidden'); } else dlog('NativeIconsHideFailed', r && r.noHandle ? 'nohandle' : ''); }); }
    else { showNativeIcons().then(() => markNative(false)); }
  }

  // ---------- Restaurar / Restablecer / Desactivar ----------
  function restoreNativeDesktop() {          // = volver a Windows normal (seguro, de emergencia)
    stopAppMonitor();
    closeAllGroupWins();
    const d = loadGroups(); d.active = false; saveGroups(d);
    ctx.setDeskActive && ctx.setDeskActive(false);
    showNativeIcons().then(() => markNative(false));
    dlog('DesktopNativeRestored');
    return { ok: true };
  }
  function disableOrganization() { return restoreNativeDesktop(); }   // no borra la config guardada
  function resetKitsuLayout() {              // borra grupos/posiciones (NO archivos, NO overrides)
    snapshot();
    closeAllGroupWins();
    saveGroups({ version: 1, active: false, hideNative: loadGroups().hideNative, locked: false, groups: [] });
    ctx.setDeskActive && ctx.setDeskActive(false);
    showNativeIcons().then(() => markNative(false));
    dlog('KitsuLayoutReset');
    return { ok: true };
  }
  function emergencyRestore() { try { stopAppMonitor(); } catch {} try { closeAllGroupWins(); } catch {} showNativeIcons().catch(() => {}); markNative(false); }

  // Ancla una ventana de grupo al ESCRITORIO (WorkerW) para que viva detrás de las apps.
  // Reintenta una vez por si Explorer tardó. Si falla, la ventana queda como estaba (no-topmost).
  function embedWindow(win) {
    const cfg = ctx.getConfig ? ctx.getConfig() : {};
    if (cfg.deskEmbed === false || process.platform !== 'win32' || !win || win.isDestroyed()) return;
    let hwnd = '';
    try { const b = win.getNativeWindowHandle(); hwnd = b.length >= 8 ? b.readBigInt64LE(0).toString() : String(b.readUInt32LE(0)); } catch { return; }
    if (!hwnd) return;
    nativeHost.embedInDesktop(hwnd, (r) => {
      if (!r || !r.ok) setTimeout(() => { if (!win.isDestroyed()) nativeHost.embedInDesktop(hwnd, () => {}); }, 1500); // un reintento
    });
  }

  // ---------- Ventanas de grupo (ancladas al escritorio, NUNCA sobre las apps) ----------
  function createGroupWindow(g, locked) {
    const win = new BrowserWindow({
      x: g.x, y: g.y, width: g.width, height: g.collapsed ? 48 : g.height,
      minWidth: 170, minHeight: 48, frame: false, transparent: true, resizable: !locked && !g.locked,
      skipTaskbar: true, show: false, hasShadow: false, fullscreenable: false, maximizable: false, minimizable: false,
      backgroundColor: '#00000000', title: 'Kitsu · ' + g.name,
      webPreferences: { preload: path.join(__dirname, '..', '..', 'group-preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    win.setAlwaysOnTop(false);               // viven al nivel del escritorio (nunca sobre juegos/apps)
    try { win.setVisibleOnAllWorkspaces(true); } catch {}
    win.loadFile(path.join(__dirname, '..', '..', 'group.html'));
    win.once('ready-to-show', async () => {
      await enrichTargets(g.items);
      const withIco = await withIcons(g.items);
      if (win.isDestroyed()) return;
      win.webContents.send('group:data', { id: g.id, name: g.name, collapsed: !!g.collapsed, locked: !!(locked || g.locked), items: withIco });
      win.showInactive();
      embedWindow(win);   // anclar al escritorio para que NO tape ninguna app
    });
    const persist = () => { const d = loadGroups(); const gg = d.groups.find((x) => x.id === g.id); if (gg && !win.isDestroyed()) { const [x, y] = win.getPosition(); const [w, h] = win.getSize(); gg.x = x; gg.y = y; gg.width = w; if (!gg.collapsed) gg.height = h; saveGroups(d); } };
    win.on('moved', persist);
    win.on('resized', persist);
    win.on('closed', () => groupWins.delete(g.id));
    groupWins.set(g.id, win);
    return win;
  }
  function closeAllGroupWins() { for (const [, w] of [...groupWins]) { try { w.close(); } catch {} } groupWins.clear(); }

  function renderGroups() {
    const d = loadGroups();
    if (!d.active) { closeAllGroupWins(); return; }
    const visible = d.groups.filter((g) => !g.hidden);
    const liveIds = new Set(visible.map((g) => g.id));
    for (const [id, w] of [...groupWins]) if (!liveIds.has(id)) { try { w.close(); } catch {} groupWins.delete(id); }
    for (const g of visible) {
      const w = groupWins.get(g.id);
      if (w && !w.isDestroyed()) {
        w.setBounds({ x: g.x, y: g.y, width: g.width, height: g.collapsed ? 48 : g.height });
        enrichTargets(g.items).then(() => withIcons(g.items)).then((ico) => { if (!w.isDestroyed()) w.webContents.send('group:data', { id: g.id, name: g.name, collapsed: !!g.collapsed, locked: !!(d.locked || g.locked), items: ico }); });
      } else createGroupWindow(g, d.locked);
    }
  }
  function showGroups(v) { if (v) { setActive(true); } else { setActive(false); } }
  function restore() { const d = loadGroups(); if (d.active && d.groups.length) { dlog('DesktopHostAttached'); renderGroups(); applyNativeIconState(); startAppMonitor(); } }

  // ---------- Auto-clasificación de apps INSTALADAS (sin pulsar Analizar) ----------
  function startAppMonitor() { const cfg = ctx.getConfig ? ctx.getConfig() : {}; if (cfg.autoApps === false) { monitor.stop(); return; } if (loadGroups().active) monitor.start(); }
  function stopAppMonitor() { monitor.stop(); }

  const NEW_MS = 48 * 3600 * 1000;   // "recién instalada" durante ~48 h
  // ¿ya existe esta app en algún grupo? (por identidad estable)
  function existingItem(data, it) {
    for (const g of data.groups) { const f = g.items.find((x) => x.id === it.id || (x.target && it.target && x.target.toLowerCase() === it.target.toLowerCase())); if (f) return { g, f }; }
    return null;
  }
  // categoría por capas: manual override → aprendido → reglas (con confianza)
  function categoryFor(it) {
    const overrides = loadOverrides(), learned = loadLearned(); const k = appKey(it);
    if (overrides[k]) return { cat: overrides[k], conf: 1, reason: 'manual' };
    if (learned[k]) return { cat: learned[k], conf: 0.9, reason: 'aprendido' };
    const c = categoryOf(it);
    const conf = (c === 'Aplicaciones' || c === 'Otros') ? 0.4 : 0.85;
    return { cat: c, conf, reason: 'reglas' };
  }
  // reflow LOCAL: solo recalcula el alto del grupo (crece si hace falta); conserva x/y/ancho.
  function localReflow(g) {
    const preset = (ctx.getConfig && ctx.getConfig().deskPreset) || 'equilibrado';
    const cellH = preset === 'compacto' ? 68 : 76, cellW = preset === 'compacto' ? 76 : 86;
    const cols = Math.max(2, Math.floor((g.width - 24) / cellW));
    const rows = Math.max(1, Math.ceil(g.items.length / cols));
    const h = Math.min(560, 40 + 24 + rows * cellH);
    if (h > g.height) g.height = h;   // solo crecer
  }
  // posición para un grupo NUEVO (categoría que aún no existe): un hueco libre, sin romper el resto.
  function freeSpot(data) {
    const area = workArea(); const w = 300, h = 160, gap = 20;
    for (let y = area.y + 20; y < area.y + area.height - h; y += h + gap) {
      for (let x = area.x + 24; x < area.x + area.width - w; x += w + gap) {
        const box = { x, y, width: w, height: h };
        if (!data.groups.some((g) => !(box.x + box.width + gap <= g.x || g.x + g.width + gap <= box.x || box.y + box.height + gap <= g.y || g.y + g.height + gap <= box.y))) return box;
      }
    }
    return { x: area.x + 40, y: area.y + 40, width: w, height: h };
  }
  function ensureGroup(data, name) {
    let g = data.groups.find((x) => x.name === name);
    if (g) return g;
    const s = freeSpot(data);
    g = { id: 'g' + Math.random().toString(36).slice(2, 9), name, x: s.x, y: s.y, width: s.width, height: s.height, monitorId: workArea().id, collapsed: false, locked: !!data.locked, hidden: false, items: [] };
    data.groups.push(g); return g;
  }
  // actualiza SOLO la ventana de un grupo (no reconstruye el resto del escritorio)
  function updateOneGroup(id) {
    const d = loadGroups(); const g = d.groups.find((x) => x.id === id); if (!g) return;
    if (!d.active) return;
    const w = groupWins.get(id);
    if (w && !w.isDestroyed()) { w.setBounds({ x: g.x, y: g.y, width: g.width, height: g.collapsed ? 48 : g.height }); enrichTargets(g.items).then(() => withIcons(g.items)).then((ico) => { if (!w.isDestroyed()) w.webContents.send('group:data', { id: g.id, name: g.name, collapsed: !!g.collapsed, locked: !!(d.locked || g.locked), items: ico }); }); }
    else createGroupWindow(g, d.locked);
  }

  async function placeInstalledApp(it) {
    const data = loadGroups();
    if (existingItem(data, it)) return;                 // ya está (evita duplicados / actualizaciones)
    let { cat, conf } = categoryFor(it);
    // confianza baja + IA disponible: pregunta UNA vez y aprende
    if (conf < 0.6 && ctx.aiClassify && ctx.getConfig && ctx.getConfig().brain && ctx.getConfig().deskAI !== false) {
      try {
        const base = it.target ? it.target.split(/[\\/]/).pop() : '';
        const text = (it.displayName || '') + (base ? ' (' + base + ')' : '') + (it.publisher ? ' [' + it.publisher + ']' : '');
        const res = await Promise.race([ctx.aiClassify([{ key: appKey(it), text }]), new Promise((r) => setTimeout(() => r(null), 10000))]);
        if (res && res[appKey(it)]) { cat = res[appKey(it)]; const learned = loadLearned(); learned[appKey(it)] = cat; saveLearned(learned); }
      } catch {}
    }
    const d2 = loadGroups();
    const g = ensureGroup(d2, cat);
    const item = { id: it.id, path: it.path, displayName: it.displayName, itemType: 'app', extension: it.extension, source: 'installed', target: it.target || '', iconLocation: it.iconLocation || '', publisher: it.publisher || '', launch: it.launch || null, isNew: true, firstSeen: Date.now() };
    g.items.unshift(item);                              // recién instalada → al principio
    localReflow(g);
    saveGroups(d2);
    lastAuto = { itemId: it.id, groupId: g.id, name: it.displayName };
    updateOneGroup(g.id);
    dlog('AppAutoAssigned', it.displayName + ' → ' + cat);
    ctx.notify('Kitsu detectó ' + (it.displayName || 'una app'), 'La añadí a ' + cat + '. (Clic para enviarla a Aplicaciones)', () => undoLastAuto());
  }
  function removeInstalledApp(it) {
    const d = loadGroups(); let changed = false;
    for (const g of d.groups) { const i = g.items.findIndex((x) => x.id === it.id); if (i >= 0) { g.items.splice(i, 1); localReflow(g); changed = true; updateOneGroupLater(g.id); } }
    if (changed) saveGroups(d);   // conserva override/learned por si se reinstala
  }
  function updateOneGroupLater(id) { setTimeout(() => updateOneGroup(id), 50); }
  function undoLastAuto() {
    if (!lastAuto) return;
    const d = loadGroups(); const g = d.groups.find((x) => x.id === lastAuto.groupId); if (!g) return;
    const i = g.items.findIndex((x) => x.id === lastAuto.itemId); if (i < 0) return;
    const [item] = g.items.splice(i, 1);
    const apps2 = ensureGroup(d, 'Aplicaciones'); apps2.items.unshift(item);
    const overrides = loadOverrides(); overrides[appKey(item)] = 'Aplicaciones'; saveOverrides(overrides);  // recuerda la corrección
    localReflow(g); localReflow(apps2); saveGroups(d);
    updateOneGroup(g.id); updateOneGroup(apps2.id);
    lastAuto = null;
  }

  function handleAppChanges(added, removed) {
    if (!loadGroups().active) return;   // solo si el Workspace está activo
    (added || []).forEach((it) => { placeInstalledApp(it).catch(() => {}); });
    (removed || []).forEach((it) => removeInstalledApp(it));
  }

  // ---------- Ventana del Organizador ----------
  function open() {
    if (orgWin && !orgWin.isDestroyed()) { activate(); return; }
    orgWin = new BrowserWindow({
      width: 740, height: 640, minWidth: 540, minHeight: 480, frame: false, resizable: true,
      alwaysOnTop: true, skipTaskbar: false, show: false, backgroundColor: '#1C1710', title: 'Kitsu · Organización del escritorio',
      webPreferences: { preload: path.join(__dirname, '..', '..', 'organizer-preload.js'), contextIsolation: true, nodeIntegration: false }
    });
    orgWin.loadFile(path.join(__dirname, '..', '..', 'organizer.html'));
    orgWin.once('ready-to-show', async () => { orgWin.show(); await sendState(); });
    orgWin.on('closed', () => { orgWin = null; });
  }
  function activate() { if (orgWin && !orgWin.isDestroyed()) { if (orgWin.isMinimized()) orgWin.restore(); orgWin.show(); orgWin.focus(); } }

  async function sendState(previewOnly) {
    if (!orgWin || orgWin.isDestroyed()) return;
    if (!items.length || !previewOnly) { await doScan(); await aiRefine(); }
    const plan = buildPlan({ preset: (ctx.getConfig && ctx.getConfig().deskPreset) || 'equilibrado' });
    dlog('DesktopPreviewStarted');
    const byId = {}; for (const it of items) byId[it.id] = it;
    const planIcons = { ...plan, groups: await Promise.all(plan.groups.map(async (g) => ({ ...g, items: await withIcons(g.items.map((i) => byId[i.id] || i)) }))) };
    const d = loadGroups();
    orgWin.webContents.send('org:state', { count: items.length, plan: planIcons, applied: d.groups.length > 0, active: !!d.active, hideNative: d.hideNative !== false, locked: !!d.locked, embed: (ctx.getConfig && ctx.getConfig().deskEmbed) !== false, autoApps: (ctx.getConfig && ctx.getConfig().autoApps) !== false, hostAvailable: hostAvailable, preset: (ctx.getConfig && ctx.getConfig().deskPreset) || 'equilibrado' });
  }

  // ---------- IPC ----------
  ipcMain.on('org:analyze', async () => { await sendState(); });
  ipcMain.handle('org:preview', async () => { if (!lastPlan) buildPlan(); dlog('DesktopPreviewStarted'); return lastPlan; });
  ipcMain.on('org:apply', () => { apply(); if (orgWin && !orgWin.isDestroyed()) orgWin.webContents.send('org:applied', { ok: true }); ctx.notify('Kitsu · Escritorio', 'Apliqué la organización en grupos (sin mover tus archivos) ✨'); sendState(true); });
  ipcMain.on('org:undo', () => { const r = undo(); if (orgWin && !orgWin.isDestroyed()) orgWin.webContents.send('org:undone', r); sendState(true); });
  ipcMain.on('org:save-layout', () => { saveLayout(); ctx.notify('Kitsu · Escritorio', 'Diseño guardado 💾'); });
  ipcMain.on('org:preset', (_e, preset) => { if (ctx.setPreset) ctx.setPreset(preset); buildPlan({ preset }); sendState(true); });
  ipcMain.on('org:set-active', (_e, v) => { setActive(!!v); sendState(true); });
  ipcMain.on('org:set-hidenative', (_e, v) => { setHideNative(!!v); sendState(true); });
  ipcMain.on('org:set-locked', (_e, v) => { setLocked(!!v); sendState(true); });
  ipcMain.on('org:set-embed', (_e, v) => { setEmbed(!!v); sendState(true); });
  ipcMain.on('org:set-autoapps', (_e, v) => { if (ctx.setAutoApps) ctx.setAutoApps(!!v); if (v) startAppMonitor(); else stopAppMonitor(); sendState(true); });
  ipcMain.on('org:reset-kitsu', () => { resetKitsuLayout(); sendState(true); if (orgWin && !orgWin.isDestroyed()) orgWin.webContents.send('org:undone', { undone: true }); });
  ipcMain.on('org:restore-native', () => { restoreNativeDesktop(); sendState(true); });
  ipcMain.on('org:close', () => { if (orgWin && !orgWin.isDestroyed()) orgWin.close(); });

  // grupos del escritorio
  ipcMain.on('group:open-item', (_e, p) => { if (p) shell.openPath(p); });
  ipcMain.on('group:collapse', (_e, { id, collapsed }) => { const d = loadGroups(); const g = d.groups.find((x) => x.id === id); if (!g) return; g.collapsed = !!collapsed; saveGroups(d); const w = groupWins.get(id); if (w && !w.isDestroyed()) w.setSize(g.width, collapsed ? 48 : g.height); });
  ipcMain.on('group:close', (_e, id) => { const d = loadGroups(); const g = d.groups.find((x) => x.id === id); if (g) { g.hidden = true; saveGroups(d); } const w = groupWins.get(id); if (w && !w.isDestroyed()) w.close(); });  // X = ocultar (conserva pertenencia)
  ipcMain.on('group:remove', (_e, id) => { snapshot(); const d = loadGroups(); d.groups = d.groups.filter((x) => x.id !== id); saveGroups(d); const w = groupWins.get(id); if (w && !w.isDestroyed()) w.close(); });  // Eliminar grupo (items quedan sin organizar; no borra archivos)
  ipcMain.on('group:rename', (_e, { id, name }) => { const d = loadGroups(); const g = d.groups.find((x) => x.id === id); if (g) { g.name = String(name || g.name).slice(0, 40); saveGroups(d); } });
  // Mover un item a otra categoría (manual): aprende la preferencia (override) y NUNCA se revierte solo.
  ipcMain.on('group:move-item', (_e, { fromId, itemId, category }) => {
    if (!category) return;
    const d = loadGroups(); const from = d.groups.find((x) => x.id === fromId); if (!from) return;
    const i = from.items.findIndex((x) => x.id === itemId); if (i < 0) return;
    const [item] = from.items.splice(i, 1);
    const to = ensureGroup(d, String(category).slice(0, 24));
    to.items.unshift(item);
    const overrides = loadOverrides(); overrides[appKey(item)] = to.name; saveOverrides(overrides);  // manual override gana siempre
    const learned = loadLearned(); learned[appKey(item)] = to.name; saveLearned(learned);
    localReflow(from); localReflow(to); saveGroups(d);
    updateOneGroup(from.id); updateOneGroup(to.id);
    dlog('ItemMovedManual', (item.displayName || '') + ' → ' + to.name);
  });
  // Añadir una app manualmente a un grupo (NO mueve el archivo; solo lo añade a la vista del grupo).
  ipcMain.on('group:add-app', async (_e, id) => {
    const { dialog } = require('electron');
    const d0 = loadGroups(); const g0 = d0.groups.find((x) => x.id === id); if (!g0) return;
    const r = await dialog.showOpenDialog({
      title: 'Añadir app a ' + g0.name,
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Apps y accesos directos', extensions: ['lnk', 'url', 'exe', 'bat', 'cmd', 'appref-ms'] }, { name: 'Todos', extensions: ['*'] }]
    });
    if (r.canceled || !r.filePaths.length) return;
    const d = loadGroups(); const g = d.groups.find((x) => x.id === id); if (!g) return;
    for (const p of r.filePaths) {
      if (g.items.some((it) => (it.path || '').toLowerCase() === p.toLowerCase())) continue;   // ya está
      const ext = path.extname(p).toLowerCase();
      const name = path.basename(p, ext) || path.basename(p);
      const it = { id: 'm' + Math.random().toString(36).slice(2, 9), path: p, displayName: name, fileName: path.basename(p), itemType: ext === '.lnk' || ext === '.url' ? 'shortcut' : 'file', extension: ext, source: 'manual', target: '', iconLocation: '' };
      g.items.push(it);
    }
    saveGroups(d);
    const w = groupWins.get(id);
    if (w && !w.isDestroyed()) { await enrichTargets(g.items); const ico = await withIcons(g.items); if (!w.isDestroyed()) w.webContents.send('group:data', { id: g.id, name: g.name, collapsed: !!g.collapsed, locked: !!(d.locked || g.locked), items: ico }); }
    ctx.notify('Kitsu · ' + g.name, 'Añadí ' + r.filePaths.length + ' app(s) al grupo ✨');
  });

  function saveLayout() {
    const d = loadGroups();
    for (const g of d.groups) { const w = groupWins.get(g.id); if (w && !w.isDestroyed()) { const [x, y] = w.getPosition(); const [width, height] = w.getSize(); g.x = x; g.y = y; g.width = width; if (!g.collapsed) g.height = height; } }
    d.area = workArea();
    saveGroups(d);
    return true;
  }

  return {
    open, activate, restore, renderGroups, showGroups, emergencyRestore,
    hasGroups: () => loadGroups().groups.length > 0,
    isActive: () => !!loadGroups().active,
    scan: () => { doScan(); return { count: items.length }; },
    getState: () => { const d = loadGroups(); return { count: items.length, groups: d.groups, active: d.active }; },
    plan: (opts) => buildPlan(opts),
    preview: () => lastPlan || buildPlan(),
    apply, undo, saveLayout, setActive, restoreNativeDesktop, resetKitsuLayout,
    __appChange: (added, removed) => handleAppChanges(added, removed)   // solo para pruebas
  };
};
