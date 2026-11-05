// DesktopClassificationService — clasificación POR CAPAS:
//   manual override → regla guardada → destino del acceso directo / nombre → heurística de nombre → extensión → fallback
// "Aplicaciones" es SOLO el último recurso. Evita sobre-clasificación (fusiona grupos diminutos).

// Reglas por palabras clave sobre: nombre visible + nombre de archivo + destino del .lnk (exe y carpeta).
// Orden = prioridad (gana la primera que coincide).
const RULES = [
  ['Universidad', /\b(pap|sst|psicolog|seminario|investigaci|universidad|tarea|clase|semestre|parcial|ensayo|tesis|apuntes|c[aá]tedra|facultad|examen|monograf)\b/i],
  ['Trabajo', /\b(trabajo|cv|curr[ií]culum|factura|cliente|proyecto|informe|reuni[oó]n|contrato|propuesta|presupuesto|n[oó]mina)\b/i],
  ['Gaming', /(steam|epic\s*games?|epicgames|ubisoft|uplay|origin|ea\s*(app|play|games|desktop)|\beados\b|gog|galaxy|riot|valorant|league of legends|battle\.?net|blizzard|rockstar|playstation|ps\s*remote|psremote|xbox|nintendo|emulator|emulador|dolphin|pcsx|retroarch|yuzu|ryujinx|desmume|citra|wemod|cheat engine|snakebite|joyxoff|dlss\s*swapper|god of war|metal gear|\bmgs\b|borderlands|outlast|darksiders|devil may cry|yu-?gi-?oh|fortnite|minecraft|\bgta\b|\bgame\b|juego)/i],
  ['Desarrollo', /(vs\s*code|vscode|visual studio|\bgit\b|github|github|\bnode\b|nodejs|python|pycharm|intellij|android studio|docker|unity|unreal|\bgcc\b|mingw|cmake|sublime text|notepad\+\+|postman|dbeaver|xampp|wampp?|laragon|\bide\b)/i],
  ['Comunicación', /(discord|zoom|microsoft teams|\bteams\b|slack|skype|whatsapp|telegram|signal|google meet|webex|thunderbird)/i],
  ['Multimedia', /(\bvlc\b|spotify|\bobs\b|audacity|premiere|photoshop|\bgimp\b|canva|capcut|davinci|kdenlive|media player|foobar|musicbee|potplayer|\bmpc\b|aimp|winamp|itunes)/i],
  ['Personalización', /(wallpaper engine|rainmeter|\blively\b|wallpaper|\btema\b|theme|icon pack|translucenttb|\bwox\b|personaliz)/i],
  ['Herramientas', /(cpu-?z|gpu-?z|hwinfo|hwmonitor|afterburner|ryzen master|intel xtu|crystaldisk|\bddu\b|rufus|guiformat|minitool|partition wizard|aomei|tenorshare|4ddig|recuva|\bhydra\b|ccleaner|cleaner|defrag|fxsound|voicemeeter|equalizer apo|winrar|7-?zip|7z|utilit|herramient)/i],
  ['Sistema', /(epson|\bhp\b|canon|brother|lexmark|printer|impresora|scanner|esc[aá]ner|logitech|\brazer\b|synapse|corsair|icue|steelseries|realtek|nvidia|geforce|\bamd\b|radeon|intel|bluetooth|driver|control panel|panel de control|device manager|administrador de dispositivos|windows)/i],
  ['Productividad', /(microsoft\s*(word|excel|powerpoint|outlook|onenote|office)|libreoffice|openoffice|\bword\b|\bexcel\b|powerpoint|outlook|onenote|notion|obsidian|todoist|trello|acrobat|foxit|onedrive|dropbox|google drive|\bdrive\b|calendar|evernote)/i],
  ['Internet', /(\bbrave\b|google chrome|\bchrome\b|firefox|mozilla|microsoft edge|\bedge\b|\bopera\b|vivaldi|\btor browser\b|navegador|browser)/i]
];

const EXT_GROUP = {
  Documentos: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'csv', 'odt', 'ods', 'rtf', 'md', 'epub'],
  Multimedia: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'tiff', 'ico', 'mp3', 'wav', 'flac', 'm4a', 'aac', 'ogg', 'mp4', 'mkv', 'avi', 'mov', 'wmv', 'webm'],
  Comprimidos: ['zip', 'rar', '7z', 'tar', 'gz', 'tgz']
};
const APP_EXT = new Set(['lnk', 'url', 'appref-ms', 'website', 'exe', 'msi', 'bat', 'appx', 'cmd']);

function extGroup(ext) {
  ext = (ext || '').replace('.', '').toLowerCase();
  if (!ext) return null;
  for (const [g, list] of Object.entries(EXT_GROUP)) if (list.includes(ext)) return g;
  return null;
}

// base para las reglas: nombre + fichero + destino (exe + carpeta del destino)
function haystack(item) {
  let t = (item.displayName || '') + ' ' + (item.fileName || '');
  if (item.target) {
    t += ' ' + item.target;                           // ruta completa del destino
    const slash = Math.max(item.target.lastIndexOf('\\'), item.target.lastIndexOf('/'));
    if (slash >= 0) t += ' ' + item.target.slice(slash + 1);  // nombre del exe
  }
  return t;
}

// Devuelve la categoría de un item aplicando las capas (sin override; el override se aplica fuera).
function categoryOf(item) {
  const hay = haystack(item);
  for (const [g, re] of RULES) if (re.test(hay)) return g;         // destino + nombre + heurística
  const eg = extGroup(item.extension); if (eg) return eg;          // extensión (doc/media/zip)
  if (item.isFolder) return 'Carpetas';
  if (APP_EXT.has((item.extension || '').replace('.', ''))) return 'Aplicaciones'; // último recurso para apps
  return 'Otros';
}

// Clave de app ESTABLE por nombre + ejecutable de destino (para lo que aprende la IA).
function appKey(item) {
  const t = item.target || '';
  const base = t ? t.slice(Math.max(t.lastIndexOf('\\'), t.lastIndexOf('/')) + 1) : '';
  return ((item.displayName || '') + '|' + base).toLowerCase().trim();
}

// Capas: override manual → aprendido por IA → regla (destino/nombre) → extensión → fallback.
// overrides: { itemId: categoría } (manual, gana). opts.learned: { appKey: categoría } (IA).
function classify(items, overrides, opts) {
  overrides = overrides || {};
  opts = opts || {};
  const learned = opts.learned || {};
  const maxGroups = opts.maxGroups || 9;
  const byId = {};
  const map = new Map();
  for (const it of items) {
    const g = overrides[it.id] || learned[appKey(it)] || categoryOf(it);
    byId[it.id] = g;
    if (!map.has(g)) map.set(g, []);
    map.get(g).push(it.id);
  }

  // Anti-sobreclasificación: si hay demasiados grupos, los diminutos (1 item) de categorías "app"
  // se funden en "Aplicaciones" (o "Otros"). Nunca tocamos Universidad/Trabajo/Documentos/Carpetas.
  const KEEP = new Set(['Universidad', 'Trabajo', 'Documentos', 'Carpetas', 'Gaming']);
  const MERGEABLE = new Set(['Sistema', 'Personalización', 'Productividad', 'Internet', 'Desarrollo', 'Comunicación', 'Multimedia', 'Herramientas']);
  if (map.size > maxGroups) {
    for (const [g, ids] of [...map]) {
      if (ids.length === 1 && MERGEABLE.has(g) && !KEEP.has(g)) {
        const id = ids[0];
        const dest = APP_EXT.has((idExt(items, id)).replace('.', '')) ? 'Aplicaciones' : 'Otros';
        map.delete(g);
        if (!map.has(dest)) map.set(dest, []);
        map.get(dest).push(id); byId[id] = dest;
        if (map.size <= maxGroups) break;
      }
    }
  }

  const order = ['Universidad', 'Trabajo', 'Gaming', 'Desarrollo', 'Comunicación', 'Herramientas', 'Sistema', 'Productividad', 'Internet', 'Multimedia', 'Personalización', 'Documentos', 'Comprimidos', 'Carpetas', 'Aplicaciones', 'Otros'];
  const names = [...map.keys()].sort((a, b) => {
    const ia = order.indexOf(a), ib = order.indexOf(b);
    if (ia !== -1 && ib !== -1) return ia - ib;
    if (ia !== -1) return -1; if (ib !== -1) return 1;
    return a.localeCompare(b);
  });
  return { groups: names.map((name) => ({ name, items: map.get(name) })), byId };
}

function idExt(items, id) { const it = items.find((x) => x.id === id); return it ? (it.extension || '') : ''; }

// Identidad estable de un item (ruta canónica + destino + fuente). Para overrides persistentes.
function itemKey(item) {
  return (item.canonicalPath || item.path || item.displayName || '').toLowerCase() + '|' + (item.source || '');
}

// Valida que cada item pertenezca a 0 o 1 grupo (nunca a dos a la vez).
function validateUniqueMembership(groups) {
  const seen = new Set();
  for (const g of groups) for (const id of g.items) { if (seen.has(id)) return false; seen.add(id); }
  return true;
}

module.exports = { classify, categoryOf, haystack, itemKey, validateUniqueMembership, appKey };
