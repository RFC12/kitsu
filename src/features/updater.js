// Auto-actualización de Kitsu desde GitHub Releases.
// Descarga e instala la nueva versión sola, sin que tengas que bajar otro .exe.
// Solo funciona en la versión INSTALADA (el instalador NSIS); la portable no se auto-actualiza.
let autoUpdater = null;
try { ({ autoUpdater } = require('electron-updater')); } catch (e) { autoUpdater = null; }

module.exports = function createUpdater(ctx) {
  // ctx: notify(title, body, onClick?), say(texto), isDev() -> bool, version() -> string
  const say = (t) => { try { ctx.say && ctx.say(t); } catch {} };
  const note = (t, b, cb) => { try { ctx.notify && ctx.notify(t, b, cb); } catch {} };

  if (!autoUpdater) {
    return {
      check: () => say('La auto-actualización no está disponible en esta versión 🛠️'),
      checkSilent: () => {},
      quitAndInstall: () => {}
    };
  }

  let mode = 'auto';          // 'auto' = silencioso | 'manual' = el usuario lo pidió
  let busy = false;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  try { autoUpdater.logger = null; } catch {}

  autoUpdater.on('update-available', (info) => {
    busy = true;
    say('¡Hay una versión nueva de Kitsu (' + (info && info.version) + ')! La estoy descargando sola 🦊⬇️');
  });
  autoUpdater.on('update-not-available', () => {
    if (mode === 'manual') say('Ya tienes la última versión de Kitsu ✨');
  });
  autoUpdater.on('download-progress', (p) => {
    if (p && Math.round(p.percent) % 25 === 0) say('Descargando actualización… ' + Math.round(p.percent) + '%');
  });
  autoUpdater.on('update-downloaded', (info) => {
    busy = false;
    const v = info && info.version;
    note('Kitsu actualizado a ' + v, 'Haz clic para instalar y reiniciar ahora (o se instalará al cerrar Kitsu).',
      () => { try { ctx.beforeQuit && ctx.beforeQuit(); autoUpdater.quitAndInstall(); } catch {} });
    say('Actualización ' + v + ' lista 💚 Se instalará al cerrar Kitsu, o haz clic en el aviso para hacerlo ya.');
  });
  autoUpdater.on('error', (e) => {
    busy = false;
    if (mode === 'manual') note('Kitsu — actualizar', 'No pude comprobar actualizaciones ahora. ' + String(e && e.message || e).slice(0, 140));
  });

  function check(manual) {
    mode = manual ? 'manual' : 'auto';
    if (ctx.isDev && ctx.isDev()) { if (manual) say('En modo desarrollo no busco actualizaciones 🛠️'); return; }
    if (busy) { if (manual) say('Ya estoy descargando la actualización ⬇️'); return; }
    if (manual) say('Buscando actualizaciones de Kitsu… 🔎');
    try { autoUpdater.checkForUpdates().catch(() => {}); } catch {}
  }

  return {
    check: () => check(true),
    checkSilent: () => check(false),
    quitAndInstall: () => { try { autoUpdater.quitAndInstall(); } catch {} }
  };
};
