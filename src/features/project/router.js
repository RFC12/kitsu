// Enrutador inteligente de Kitsu: según lo que pidas decide CÓMO hacerlo (analizar documento, responder,
// buscar en internet, ver imágenes o actuar en tu PC con el agente) y QUÉ modelo instalado conviene.
// Es modular y explicable: devuelve la ruta, el modelo y el motivo para que la interfaz lo muestre.
'use strict';

const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const ACT = /\b(corrig\w*|arregl\w*|repar\w*|implement\w*|program\w*|refactoriz\w*|modific\w*|edit\w*|cambi[ae]\w*|agreg\w*|añad\w*|anad\w*|crea\w*|genera\w* (un |el |los )?(archivo|codigo|script|componente|pagina|funcion|test|prueba)|escrib\w* (un |el )?(archivo|codigo|script|funcion|test)|ejecut\w*|corre\w* (las )?prueba|compil\w*|instal\w*|actualiz\w* (las )?dependencia|depur\w*|debug\w*|elimin\w* (el |la )?(archivo|funcion|codigo)|borr\w* (el |la )?(archivo|carpeta)|mueve\w*|renombr\w*|commit|push|rama|branch|merge|pull request|issue|optimiz\w* (el |la |mi )?(codigo|proyecto|funcion|rendimiento)|migr\w*|configur\w*|ajust\w*|mejor\w* (el |la |mi )?(codigo|proyecto|programa|app|funcion)|test(s)? fall|prueba(s)? fall|no compila|error en|bug|falla)\b/;
const DOCQ = /\b(de que trata|que dice|resum\w*|analiz\w*|explic\w*|extra\w*|traduc\w*|compar\w*|revis\w* (el |este |la |esta )?(documento|pdf|archivo|informe|contrato|texto)|puntos clave|conclusion\w*|hallazgo\w*|lee\w*|que contiene|de que va|pregunta\w* sobre|segun (el|este|la) (documento|pdf|archivo|informe))\b/;
const WEB = /\b(busca\w* (en )?(internet|la web|google|online)|en internet|en la web|noticia\w*|ultima\w* (version|noticia)|hoy|actual\w*|precio\w*|cotizacion|clima|tiempo en|quien gano|resultado\w* del|novedades de|documentacion oficial|que hay de nuevo|tendencia\w*|lanzamiento\w*|investiga\w*|con fuentes|cuanto (cuesta|vale)|que paso (con|en)|quien es (el|la) (actual|presidente|ceo|director)|este ano|esta semana)\b/;
// Trabajo de programación sobre algo concreto del PC (juego, app, port, repo…) → agente con carpeta
const PROJ = /\b(optimiz\w*|parche\w*|parchar|porte\w*|portar|modd?e\w*|arregl\w*|repar\w*|soluciona\w*|compil\w*|program\w*|refactoriz\w*|depur\w*|debug\w*|mejor\w*|modific\w*|edit\w*|actualiz\w*|haz que (funcione|corra|abra|arranque)|hazlo (funcionar|correr))\b.{0,60}\b(juego|app|aplicacion|programa|port|proyecto|repo\w*|codigo|emulador|mod|motor|engine|launcher|servidor|bot|sitio|web|pagina|script|kitsu|addon|plugin|extension)\b(?!.{0,6}\b(de|del) (mi )?(pc|windows|equipo)\b)/;
const CODEQ = /\b(codigo|funcion|clase|javascript|typescript|python|java|c#|c\+\+|rust|golang|sql|regex|api|algoritmo|electron|react|node|html|css|script|error|excepcion|stack ?trace)\b/;
const PC = /\b((mi|mis|el|este|tu) (pc|computador|computadora|ordenador|equipo|portatil|laptop|windows)|discos?( duros?)?|espacio (libre|en disco|disponible|me queda|queda)|almacenamiento|particion\w*|unidad(es)? [a-z]:|\b[c-h]:|que hora|la hora|hora es|fecha (de hoy|actual)|que dia es|memoria ram|\bram\b|cpu|procesador|tarjeta (grafica|de video)|gpu|vram|bateria|procesos?|programas? (abiertos|instalados|que tengo)|apps? instaladas|tengo instalad\w*|instalad[oa]s? en mi|mis (archivos|carpetas|descargas|documentos|fotos|imagenes|videos|musica|juegos)|(en|de) (mi|el) (escritorio|descargas|documentos)|carpeta (de )?(descargas|documentos|escritorio|imagenes)|busca\w* (el |un |los |mis )?archivos?|encuentra\w* (el |un |los |mis )?archivos?|cuanto (ocupa|pesa)|que ocupa (mas )?espacio|libera\w* espacio|direccion ip|mi ip|\bwifi\b|uptime|encendido desde|abre (el |la |mi )?(carpeta|archivo|programa|app|aplicacion)|cierra (el |la )?(programa|app|aplicacion|proceso)|sistema operativo|version de windows|nombre de (mi|el) (pc|equipo)|(mi|la|tu) pantalla|captura (de )?pantalla|pantallazo|screenshot|que (ves|hay) en (mi|la) pantalla|(esta|una|la) (foto|imagen) (de|en) (mi|el) (escritorio|descargas|pc|carpeta)|mis (fotos|imagenes|capturas)|optimiza\w* (mi |el |la |este )?(pc|equipo|computador\w*|windows|juego\w*|rendimiento|sistema)|rendimiento (de|del|en) (mi |el )?(pc|juego\w*|equipo)|\bfps\b|stuttering|tirones|se (me )?(traba|congela|cierra) (el|mi) (juego|pc)|(el|mi) juego (va|corre) (lento|mal)|no (abre|inicia|arranca) (el|mi) juego|directx|vcredist|visual c\+\+|runtime\w*|instala\w* (java|net|directx|xna|vulkan|drivers?|controladores)|actualiza\w* (mis |los )?(programas|drivers|controladores)|cache de (shaders|directx|nvidia))\b/;
const DESIGN = /\b(disen\w*|logo\w*|logotipo|poster|afiche|flyer|volante|banner|landing|pagina web|sitio web|web de|interfaz|ui de|mockup|maqueta|tarjeta de (presentacion|visita|invitacion)|invitacion|infografia|plantilla|portada|icono\w*|svg|paleta de colores|menu de restaurante|presentacion visual|dashboard|curriculum visual|html|css)\b/;
const CREATIVE = /\b(poema|poesia|cuento|historia corta|relato|guion|cancion|letra original|eslogan|slogan|frase\w* (para|de)|nombre\w* para|lluvia de ideas|ideas creativas|ideas para|chiste|discurso|brindis|carta (de amor|creativa)|creativ\w*|inventa\w*|imagina\w*|campana publicitaria|copy|caption|descripcion atractiva|storytelling|personaje)\b/;
const REASON = /\b(por que|razona|demuestra|calcula|compara|ventajas y desventajas|pros y contras|decide|estrategia|plan de|diagnostic\w*|analiza a fondo|paso a paso)\b/;

const LANG_WORDS = { ingles: 'Inglés', english: 'Inglés', espanol: 'Español', castellano: 'Español', spanish: 'Español', frances: 'Francés', aleman: 'Alemán', portugues: 'Portugués', italiano: 'Italiano', japones: 'Japonés', chino: 'Chino', coreano: 'Coreano', ruso: 'Ruso', arabe: 'Árabe', neerlandes: 'Neerlandés', holandes: 'Neerlandés', polaco: 'Polaco', turco: 'Turco', hindi: 'Hindi', catalan: 'Catalán' };
function targetLang(t) { const m = /\b(?:a|al|en|into|to)\s+(ingles|english|espanol|castellano|spanish|frances|aleman|portugues|italiano|japones|chino|coreano|ruso|arabe|neerlandes|holandes|polaco|turco|hindi|catalan)\b/.exec(t) || /\b(ingles|english|espanol|castellano|frances|aleman|portugues|italiano|japones|chino|coreano|ruso|arabe|polaco|turco|hindi|catalan)\b/.exec(t); return m ? LANG_WORDS[m[1]] : ''; }   // '' = el idioma de Kitsu
/** Clasifica la petición. ctx: { attachments:[{kind,image,text}], hasFolder, files:[rutas del proyecto] } */
function classify(text, ctx = {}) {
  const t = norm(text);
  const att = ctx.attachments || [];
  const hasImg = att.some((a) => a.image);
  const TRANS = /\b(traduc\w*|translate|pasa\w* (a|al) (ingles|espanol|frances|aleman|portugues|italiano|japones|chino|coreano|ruso)|en (ingles|espanol|frances|aleman|portugues|italiano|japones|chino|coreano|ruso) (por favor|porfa)?$)\b/;
  if (att.length && TRANS.test(t)) return { route: 'translate', web: false, kind: 'translate', why: 'quieres el archivo traducido conservando su diseño', target: targetLang(t) };
  const hasDoc = att.some((a) => a.text);
  const mentionsFile = (ctx.files || []).some((f) => { const b = norm(f.split('/').pop()); return b.length > 3 && t.includes(b); });
  const wantsAct = ACT.test(t);
  const why = [];
  let route = 'chat', web = false, kind = 'general';
  if (hasImg && !wantsAct) { route = 'vision'; kind = 'vision'; why.push('adjuntaste imágenes'); }
  else if (hasDoc && (DOCQ.test(t) || !wantsAct || !ctx.hasFolder)) { route = 'docs'; kind = 'docs'; why.push('preguntas sobre el documento adjunto'); }
  else if (!ctx.hasFolder && !att.length && (PROJ.test(t) || (/[a-z]:[\\/]/i.test(String(text)) && (wantsAct || PROJ.test(t) || /\b(parche\w*|parchar|optimiz\w*|porte\w*|portar|modd?e\w*|haz que|revisa|analiza|trabaja)\b/.test(t))))) { route = 'agent'; kind = 'code'; why.push('es un trabajo de programación sobre una carpeta de tu PC: te ayudo a elegirla y entra el agente'); return { route, web: false, kind, why: why.join(' · '), needFolder: true }; }
  else if (ctx.hasFolder && !hasImg && (PROJ.test(t) || /\boptimiz\w* (el |este |mi |la )?(juego|port|app|aplicacion|programa|codigo|proyecto)\b/.test(t)) && !/\b(mi|el|este) (pc|equipo|computador\w*|windows)\b/.test(t)) { route = 'agent'; kind = 'code'; why.push('trabajo sobre la carpeta de este proyecto'); }
  else if (PC.test(t) && !mentionsFile && !/\b(codigo|funcion|prueba|test|bug|compil\w*|repositorio|commit)\b/.test(t)) { route = 'pc'; kind = 'pc'; why.push('preguntas por tu PC: lo reviso con acceso real'); }
  else if ((wantsAct || mentionsFile) && ctx.hasFolder) { route = 'agent'; kind = 'code'; why.push(mentionsFile ? 'mencionas archivos del proyecto' : 'pides cambios o ejecutar algo en tu proyecto'); }
  else if (wantsAct && !ctx.hasFolder) { route = 'chat'; kind = CODEQ.test(t) ? 'code' : 'general'; why.push('pides un cambio, pero este proyecto no tiene carpeta: te respondo en el chat'); }
  else if (DESIGN.test(t) && !/\b(explica|que es|como funciona)\b/.test(t)) { route = 'design'; kind = 'design'; why.push('pides un diseño: lo creo y lo verás en vivo'); }
  else if (CREATIVE.test(t)) { route = 'creative'; kind = 'creative'; why.push('tarea creativa'); }
  else { route = 'chat'; kind = CODEQ.test(t) ? 'code' : REASON.test(t) ? 'reason' : 'general'; why.push(kind === 'code' ? 'pregunta de programación' : kind === 'reason' ? 'pide razonar o comparar' : 'pregunta o redacción'); }
  if (route !== 'agent' && WEB.test(t)) { web = true; why.push('necesita información actual de internet'); }
  return { route, web, kind, why: why.join(' · ') };
}

// Preferencias por tipo de tarea (familias de modelos; la primera que esté instalada y quepa gana)
const PREF = {
  code: [/qwen4/, /qwen3-coder/, /qwen2\.5-coder/, /gpt-oss/, /glm-4\.\d+-flash|glm/, /deepseek-coder/, /qwen3(?!-coder)/, /qwen2\.5/, /llama3\.[1-9]/, /mistral|codestral|devstral/],
  pc: [/qwen3(?!-coder)/, /qwen2\.5(?!-coder)/, /gpt-oss/, /qwen2\.5-coder/, /qwen3-coder/, /glm/, /llama3\.[1-9]/, /mistral/],
  agent: [/qwen4/, /qwen3-coder/, /qwen2\.5-coder/, /gpt-oss/, /glm-4\.\d+-flash|glm/, /qwen3(?!-coder)/, /qwen2\.5/, /llama3\.[1-9]/, /mistral|devstral/],
  reason: [/qwen4/, /deepseek-r1/, /gpt-oss/, /qwen3(?!-coder)/, /glm/, /qwen2\.5(?!-coder)/, /llama3/],
  docs: [/qwen3(?!-coder)/, /qwen2\.5(?!-coder)/, /gpt-oss/, /glm/, /llama3/, /gemma/, /mistral/, /deepseek-r1/],
  general: [/qwen3(?!-coder)/, /qwen2\.5(?!-coder)/, /gpt-oss/, /llama3/, /gemma/, /glm/, /mistral/],
  design: [/qwen4/, /qwen3-coder/, /qwen2\.5-coder/, /gpt-oss/, /glm/, /qwen3(?!-coder)/, /qwen2\.5/, /deepseek-coder/, /llama3/],
  creative: [/qwen3(?!-coder)/, /gpt-oss/, /qwen2\.5(?!-coder)/, /glm/, /llama3/, /gemma/, /mistral/],
  vision: [/qwen3-vl/, /qwen2\.5vl|qwen.*vl/, /gemma3/, /llama3\.2-vision/, /minicpm-v/, /llava/, /moondream/]
};

/**
 * Elige el modelo. installed: [{name,size,tools,vision,thinking}], fitOf(size)->{where}, bench (resultado guardado)
 */
function chooseModel(cls, installed, { fitOf, bench, fallback, preferred, agentModel } = {}) {
  installed = installed.filter((m) => !/^kitsu-/.test(m.name));   // variantes internas de contexto (OpenCode/Aider)
  const usable = installed.filter((m) => !m.embedding && (!fitOf || fitOf(m.size).where !== 'no'));
  const pool = usable.length ? usable : installed;
  if (!pool.length) return { model: '', reason: 'No hay modelos instalados' };
  const fast = (m) => (fitOf ? ({ gpu: 0, mixto: 1, cpu: 2 }[fitOf(m.size).where] ?? 3) : 0);
  const key = cls.route === 'pc' ? 'pc' : cls.route === 'agent' ? 'agent' : cls.route === 'vision' ? 'vision' : cls.kind;
  // Agente: si el banco de pruebas de este PC recomendó uno, manda ese.
  if (cls.route === 'agent' && !agentModel && bench && bench.recommended && pool.some((m) => m.name === bench.recommended)) return { model: bench.recommended, reason: 'el más rápido que resolvió la prueba en tu PC' };
  // Modelo pesado para programar (p. ej. Qwen4-35B-A3B): agente, código, diseño y razonamiento profundo
  const heavy = agentModel && pool.find((m) => m.name === agentModel || m.name === agentModel + ':latest');
  if (heavy && cls.route !== 'vision' && (cls.route === 'agent' || ['code', 'design'].includes(cls.kind) || (cls.route === 'pc' && cls.goal) || (cls.kind === 'reason' && cls.think))) return { model: heavy.name, reason: 'tu modelo de programación (Qwen4 MoE: más capaz en código y tareas largas)' };
  // Modelo principal elegido para este PC (p. ej. qwen3-vl:8b: ve, usa herramientas y razona): un solo modelo cargado = sin recargas
  const main = preferred && pool.find((m) => m.name === preferred || m.name === preferred + ':latest');
  if (main && (cls.route !== 'vision' || main.vision) && (!['agent', 'pc'].includes(cls.route) || main.tools !== false)) return { model: main.name, reason: 'tu modelo principal (siempre cargado: respuesta inmediata)' };
  let cands = pool;
  if (cls.route === 'agent' || cls.route === 'pc') { const withTools = pool.filter((m) => m.tools); if (withTools.length) cands = withTools; }
  if (cls.route !== 'vision') { const nv = cands.filter((m) => !m.vision); if (nv.length) cands = nv; }
  if (cls.route === 'vision') { const vis = pool.filter((m) => m.vision); if (!vis.length) return { model: pickGeneral(), reason: 'no tienes un modelo con visión instalado', noVision: true }; cands = vis; }
  for (const re of PREF[key] || PREF.general) {
    const hits = cands.filter((m) => re.test(m.name)).sort((a, b) => fast(a) - fast(b) || b.size - a.size);
    if (hits.length) return { model: hits[0].name, reason: reasonFor(key, hits[0], fitOf) };
  }
  const best = cands.slice().sort((a, b) => fast(a) - fast(b) || b.size - a.size)[0];
  return { model: best.name, reason: reasonFor(key, best, fitOf) };
  function pickGeneral() { for (const re of PREF.docs) { const h = pool.filter((m) => re.test(m.name)).sort((a, b) => fast(a) - fast(b))[0]; if (h) return h.name; } return fallback || pool[0].name; }
}
function reasonFor(key, m, fitOf) {
  const what = { agent: 'herramientas de programación', code: 'código', reason: 'razonamiento', docs: 'leer y resumir documentos', general: 'conversación y redacción', vision: 'ver imágenes', pc: 'consultar y manejar tu PC con herramientas', design: 'diseño (HTML/CSS/SVG)', creative: 'escritura creativa' }[key] || 'esta tarea';
  const where = fitOf ? { gpu: 'cabe entero en tu GPU', mixto: 'GPU + RAM', cpu: 'por CPU' }[fitOf(m.size).where] || '' : '';
  return `mejor opción instalada para ${what}${where ? ' · ' + where : ''}`;
}

const LABEL = { translate: '🌍 Traducir archivo', agent: '🤖 Agente en tu proyecto', docs: '📄 Analizar documento', vision: '👁 Analizar imagen', chat: '💬 Responder', pc: '🖥️ Revisar tu PC', design: '🎨 Diseñar', creative: '✍️ Crear' };
module.exports = { norm, targetLang, classify, chooseModel, LABEL };
