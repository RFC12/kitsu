// Detecta los navegadores instalados y carga la extensión de Kitsu (que incluye el
// quita-muros anti-adblock). Nota honesta: Chrome/Edge/Brave NO permiten que un
// programa instale una extensión en silencio (es una protección del navegador).
// Lo máximo que se puede hacer sin la Web Store es:
//   a) abrir el navegador con --load-extension (la carga para esa sesión), o
//   b) abrir la página de extensiones y que el usuario pulse "Cargar descomprimida".
const fs = require('fs');
const { spawn } = require('child_process');

function envPath(p) { return p.replace(/%([^%]+)%/g, (_, k) => process.env[k] || ''); }

const BROWSERS = [
  { id: 'chrome', name: 'Google Chrome', ext: 'chrome://extensions', paths: ['%ProgramFiles%\\Google\\Chrome\\Application\\chrome.exe', '%ProgramFiles(x86)%\\Google\\Chrome\\Application\\chrome.exe', '%LocalAppData%\\Google\\Chrome\\Application\\chrome.exe'] },
  { id: 'edge', name: 'Microsoft Edge', ext: 'edge://extensions', paths: ['%ProgramFiles(x86)%\\Microsoft\\Edge\\Application\\msedge.exe', '%ProgramFiles%\\Microsoft\\Edge\\Application\\msedge.exe'] },
  { id: 'brave', name: 'Brave', ext: 'brave://extensions', paths: ['%ProgramFiles%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe', '%ProgramFiles(x86)%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe', '%LocalAppData%\\BraveSoftware\\Brave-Browser\\Application\\brave.exe'] },
  { id: 'opera', name: 'Opera', ext: 'opera://extensions', paths: ['%LocalAppData%\\Programs\\Opera\\opera.exe'] },
  { id: 'operagx', name: 'Opera GX', ext: 'opera://extensions', paths: ['%LocalAppData%\\Programs\\Opera GX\\opera.exe'] },
  { id: 'vivaldi', name: 'Vivaldi', ext: 'vivaldi://extensions', paths: ['%LocalAppData%\\Vivaldi\\Application\\vivaldi.exe', '%ProgramFiles%\\Vivaldi\\Application\\vivaldi.exe'] }
];

function detect() {
  const found = [];
  for (const b of BROWSERS) {
    for (const p of b.paths) {
      const full = envPath(p);
      try { if (full && fs.existsSync(full)) { found.push({ id: b.id, name: b.name, ext: b.ext, exe: full }); break; } } catch (e) {}
    }
  }
  return found;
}

module.exports = function createAdblock(ctx) {
  const extDir = () => ctx.extDir();

  function launchWith(b) {
    try { spawn(b.exe, ['--load-extension=' + extDir()], { detached: true, stdio: 'ignore' }).unref(); return true; }
    catch (e) { return false; }
  }
  function openExtensionsPage(b) {
    try { spawn(b.exe, [b.ext], { detached: true, stdio: 'ignore' }).unref(); return true; }
    catch (e) { return false; }
  }

  // Acción principal: detecta navegadores y los abre ya con la extensión cargada.
  function install() {
    const list = detect();
    if (!list.length) {
      ctx.notify('Kitsu — anti-adblock', 'No encontré navegadores compatibles (Chrome, Edge, Brave, Opera o Vivaldi). Instala uno y vuelve a intentarlo.');
      return { found: 0, opened: 0 };
    }
    try { ctx.copy(extDir()); } catch (e) {}
    let opened = 0;
    for (const b of list) { if (launchWith(b)) opened++; }
    ctx.notify('Kitsu — anti-adblock',
      `Abrí ${opened} navegador(es) con la ayuda anti-adblock cargada 🛡️. Si el navegador ya estaba abierto, ciérralo del todo y pulsa esto otra vez, o usa "Cargar manualmente" (la carpeta ya está copiada).`);
    ctx.sendFox('Activé la ayuda anti-adblock en tus navegadores 🛡️');
    return { found: list.length, opened, dir: extDir(), browsers: list.map((b) => b.name) };
  }

  // Alternativa fiable: abre la página de extensiones y copia la carpeta para "Cargar descomprimida".
  function loadUnpacked() {
    const list = detect();
    if (!list.length) { ctx.notify('Kitsu — anti-adblock', 'No encontré navegadores compatibles.'); return { found: 0 }; }
    try { ctx.copy(extDir()); } catch (e) {}
    for (const b of list) openExtensionsPage(b);
    ctx.notify('Kitsu — anti-adblock',
      'Abrí la página de extensiones. Activa "Modo desarrollador" (arriba a la derecha) y pulsa "Cargar descomprimida": la carpeta de la extensión ya está COPIADA, solo pégala. 🦊');
    ctx.sendFox('Te abrí las extensiones: activa "Modo desarrollador" y "Cargar descomprimida" 🧩');
    return { found: list.length };
  }

  return { detectBrowsers: detect, install, loadUnpacked, launchWith, openExtensionsPage, extDir };
};
