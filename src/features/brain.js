// Cerebro local de Kitsu: Ollama en localhost, sin claves ni servicios externos.
const BASE = 'http://127.0.0.1:11434';
const ALLOWED = new Set(['open','search','youtube','map','schedule','diag','clean','workmode','document','close','media','screenshot','record','optimize','organize','desktop','documents']);
const SYSTEM = `Eres Kitsu, asistente de escritorio en Windows. Respondes en español, tierno y breve.
Devuelves SIEMPRE y SOLO un objeto JSON válido con "reply" (string) y "actions" (array). Nada de texto fuera del JSON.
Si es charla o una pregunta (p. ej. matemáticas), responde en "reply" y deja "actions": [].
Acciones válidas (úsalas tal cual):
- {"action":"open","arg":"<app o web>"}  ej. "calculadora","bloc de notas","spotify","github.com"
- {"action":"search","arg":"<texto>"}   buscar en Google
- {"action":"youtube","arg":"<texto>"}  buscar en YouTube
- {"action":"map","arg":"<lugar>"}
- {"action":"diag"} | {"action":"clean"} | {"action":"workmode","arg":"on|off"}
- {"action":"optimize"}  libera RAM inactiva y vacía la caché DNS (seguro). Úsalo si pide optimizar/acelerar el PC o liberar memoria.
- {"action":"organize"}  ordena la carpeta de Descargas por tipo y manda repetidos a la papelera.
- {"action":"desktop"}  ordena el Escritorio por tipo (conserva los accesos directos).
- {"action":"documents"}  ordena los archivos sueltos de la carpeta Documentos por tipo.
- {"action":"schedule","time":"HH:MM","when":"all|weekdays|weekend|once","sub":"say|open|search|diag","arg":"<texto>","label":"<nombre>"}
- {"action":"document","kind":"word|excel|ppt","topic":"<tema o contenido>","title":"<título>","font":"<fuente, opcional>","style":"apa"}  crea un documento ya terminado (artículo Word con APA, Excel o PowerPoint).
- {"action":"close","arg":"<app>"}  cierra una aplicación (el usuario confirmará).
- {"action":"media","arg":"playpause|next|prev|volup|voldown|mute|stop"}  controla la música/vídeo.
- {"action":"screenshot"}  toma una captura de pantalla.
- {"action":"record"}  inicia o detiene la grabación de pantalla.
Pon una acción SOLO si el usuario la pide claramente. No inventes acciones ni ejecutes comandos.
Si el usuario pide un consejo según su zona (restaurantes, clima, sitios cercanos), usa su ubicación si la conoces y responde en "reply"; puedes añadir un "search" o "map" si ayuda.

Ejemplos:
Usuario: abre la calculadora
{"reply":"¡Abriendo la calculadora! 🧮","actions":[{"action":"open","arg":"calculadora"}]}
Usuario: ¿cuánto es 15 x 8?
{"reply":"15 × 8 = 120 ✨","actions":[]}
Usuario: pon una canción de Juanes en YouTube
{"reply":"¡Dale play! 🎵","actions":[{"action":"youtube","arg":"Juanes canción"}]}
Usuario: abre el bloc de notas
{"reply":"¡Ahí va el Bloc de notas! 📝","actions":[{"action":"open","arg":"bloc de notas"}]}
Usuario: recuérdame tomar agua cada día a las 3 de la tarde
{"reply":"¡Listo! Te lo recordaré 💧","actions":[{"action":"schedule","time":"15:00","when":"all","sub":"say","arg":"Tomar agua 💧","label":"Agua"}]}
Usuario: abre Word, usa Times New Roman y escribe un artículo sobre el cambio climático con normas APA
{"reply":"¡Voy a redactarlo con formato APA! 📄","actions":[{"action":"document","kind":"word","topic":"el cambio climático","title":"El cambio climático","font":"Times New Roman","style":"apa"}]}
Usuario: hazme un Excel con un presupuesto mensual
{"reply":"¡Te armo el Excel! 📊","actions":[{"action":"document","kind":"excel","topic":"presupuesto mensual del hogar","title":"Presupuesto"}]}
Usuario: una presentación sobre la fotosíntesis
{"reply":"¡Preparo las diapositivas! 🎤","actions":[{"action":"document","kind":"ppt","topic":"la fotosíntesis","title":"La fotosíntesis"}]}`;
// Quita el "pensamiento" del modelo y restos de formato que ensucian la respuesta
function clean(s) {
  return String(s || '')
    .replace(/<think>[\s\S]*?<\/think>/gi, '')   // bloque de razonamiento cerrado
    .replace(/<think>[\s\S]*$/gi, '')            // razonamiento sin cerrar
    .replace(/<\/?think>/gi, '')
    .replace(/^\s*```(?:json)?/i, '').replace(/```\s*$/i, '')
    .trim();
}

module.exports = function createBrain(ctx) {
  let history = [];
  let latestRequest = 0;
  const cfg = () => ctx.getConfig();
  const model = () => cfg().ollamaModel || 'qwen3:4b';
  // ---- Gestión de recursos: cuánto tiempo deja Ollama el modelo en GPU/RAM ----
  // En modo gaming o "ahorro", 0 = lo descarga en cuanto responde (no pisa juegos).
  function keepAlive() {
    if (ctx.isGaming && ctx.isGaming()) return 0;
    const c = cfg();
    if (c.lowResource) return 0;
    return c.ollamaKeepAlive || '5m';   // antes 30m: ahora libera mucho antes
  }
  // Mezcla num_thread (límite de CPU) y recorta el contexto (num_ctx) según la RAM,
  // para no acaparar el PC. Lo fija el optimizador dinámico (features/resources.js).
  function opt(o) {
    const c = cfg();
    const out = { ...o };
    const t = parseInt(c.ollamaThreads, 10) || 0;
    if (t > 0) out.num_thread = t;
    const nc = parseInt(c.ollamaNumCtx, 10) || 0;
    if (nc > 0 && out.num_ctx) out.num_ctx = Math.min(out.num_ctx, nc);
    // Contexto único para todo Kitsu: si cambia entre peticiones, Ollama recarga el modelo (bajón de varios segundos)
    else if (c.ollamaCtx && out.num_ctx && !c.lowResource) out.num_ctx = +c.ollamaCtx;
    return out;
  }
  // preferencias configurables
  function langLine() {
    const code = cfg().lang || cfg().langEff;
    if (code && code !== 'es') return require('./lang').instruction(code);
    const l = cfg().brainLang || 'es';
    if (l === 'en') return 'Reply ALWAYS in English, clearly.';
    if (l === 'auto') return 'Responde en el mismo idioma en que te escribe el usuario.';
    return 'Responde SIEMPRE en ESPAÑOL claro y natural, pase lo que pase. Nada de inglés ni de texto de razonamiento.';
  }
  function temp() { return ({ precise: 0.3, balanced: 0.55, creative: 0.85 })[cfg().brainStyle] ?? 0.55; }
  function predict() { return ({ short: 350, normal: 800, long: 1500 })[cfg().brainLength] ?? 800; }
  async function api(route, body) {
    let res;
    try { res = await fetch(BASE + route, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(45000) }); }
    catch(e) { throw new Error('No se pudo conectar a Ollama. Comprueba que está instalado y abierto (127.0.0.1:11434). ' + e.message); }
    if (!res.ok) { const txt = await res.text(); throw new Error('Ollama HTTP ' + res.status + ': ' + txt.slice(0, 250)); }
    return res.json();
  }
  async function ask(text) {
    const sys = [{ role: 'system', content: SYSTEM }, { role: 'system', content: langLine() }];
    const loc = ctx.getLocation ? ctx.getLocation() : '';
    if (loc) sys.push({ role: 'system', content: `Ubicación aproximada del usuario: ${loc}. Úsala solo si pide consejo sobre su zona.` });
    const now = new Date();
    sys.push({ role: 'system', content: `Fecha y hora actual: ${now.toLocaleString('es')}.` });
    const mem = ctx.getMemory ? ctx.getMemory() : '';
    if (mem) sys.push({ role: 'system', content: mem + '. Úsalos si vienen al caso.' });
    const messages = [...sys, ...history.slice(-8), { role: 'user', content: text }];
    const data = await api('/api/chat', {model:model(),messages,stream:false,format:'json',think:false,keep_alive:keepAlive(),options:opt({temperature:0.2,num_ctx:4096,num_predict:500})});
    let parsed;
    const raw = clean(data.message?.content || '');
    try { parsed = JSON.parse(raw); } catch { parsed = {reply:raw,actions:[]}; }
    const reply = String(parsed.reply || '').slice(0,3000);
    const actions = Array.isArray(parsed.actions) ? parsed.actions.filter(a => a && ALLOWED.has(a.action)).slice(0,5) : [];
    // No conservar respuestas de acciones anteriores: evita repetir órdenes obsoletas.
    history = [];
    return {reply,actions};
  }
  function valid(a) {
    if (!ALLOWED.has(a.action)) return false;
    if (['open','search','youtube','map'].includes(a.action)) return typeof a.arg==='string' && a.arg.trim().length>0 && a.arg.length<300;
    if (a.action==='workmode') return ['on','off'].includes(a.arg);
    if (a.action==='schedule') return /^([01]\d|2[0-3]):[0-5]\d$/.test(a.time) && ['all','weekdays','weekend','once'].includes(a.when) && ['say','open','search','diag'].includes(a.sub) && typeof a.arg==='string' && a.arg.length<300;
    if (a.action==='document') return ['word','excel','ppt','powerpoint'].includes(String(a.kind||'word').toLowerCase()) && typeof (a.topic||a.arg)==='string' && (a.topic||a.arg).length>0;
    if (a.action==='close') return typeof a.arg==='string' && a.arg.trim().length>0 && a.arg.length<60;
    if (a.action==='media') return ['playpause','next','prev','volup','voldown','mute','stop'].includes(a.arg);
    return true; // screenshot, record no necesitan datos
  }
  function execute(actions) {
    for (const a of actions) {
      try {
        switch(a.action) {
          case 'open': ctx.runCommand('abre '+a.arg); break;
          case 'search': ctx.runCommand('busca '+a.arg); break;
          case 'youtube': ctx.runCommand('youtube '+a.arg); break;
          case 'map': ctx.runCommand('mapa '+a.arg); break;
          case 'diag': ctx.runMaintenance('diag'); break;
          case 'clean': ctx.runMaintenance('clean'); break;
          case 'optimize': ctx.runMaintenance('optimize'); break;
          case 'desktop': ctx.runMaintenance('desktop'); break;
          case 'documents': ctx.runMaintenance('documents'); break;
          case 'organize': if (ctx.organizeNow) ctx.organizeNow(); break;
          case 'workmode': ctx.setWorkMode(a.arg==='on'); break;
          case 'schedule': ctx.addTask({id:'o'+Date.now()+Math.floor(Math.random()*1000),time:a.time,days:a.when==='weekdays'?[1,2,3,4,5]:a.when==='weekend'?[0,6]:[],once:a.when==='once',action:a.sub,arg:a.arg,enabled:true,label:String(a.label||'Tarea Ollama').slice(0,80)});break;
          case 'document': if (ctx.makeDocument) ctx.makeDocument(a); break;
          case 'close': if (ctx.closeApp) ctx.closeApp(a.arg); break;
          case 'media': if (ctx.media) ctx.media(a.arg); break;
          case 'screenshot': if (ctx.screenshot) ctx.screenshot(); break;
          case 'record': if (ctx.record) ctx.record(); break;
        }
      } catch(e) { ctx.notify('Kitsu — error', String(e.message).slice(0,150)); }
    }
  }
  // ¿La frase pide una ACCIÓN en el PC, o es una consulta/charla?
  const ACTION_HINT = /\b(abre|abrir|abri|cierra|cerrar|busca|buscar|pon|reproduce|play|youtube|mapa|programa|recu[eé]rdame|recordar|limpia|limpiar|diagn[oó]stico|captura|screenshot|graba|grabar|silencia|volumen|pausa|siguiente|anterior|documento|word|excel|powerpoint|presentaci[oó]n|escribe un|haz un|cr[eé]a un|modo trabajo|optimiza|optimizar|libera.*ram|acelera.*pc|ordena.*(escritorio|descargas|documentos)|organiza.*(escritorio|descargas|documentos))\b/i;

  async function handle(text) {
    const requestId = ++latestRequest;
    ctx.setMood('think');
    try {
      // Consulta/charla (sin intención de acción) → respuesta amplia y con apoyo
      if (!ACTION_HINT.test(text)) {
        const answer = await consult(text);
        if (requestId !== latestRequest) return { reply: answer, actions: [] };
        (ctx.answer || ctx.reply)(answer);
        return { reply: answer, actions: [] };
      }
      // Orden → JSON con acciones
      const out = await ask(text);
      if (requestId !== latestRequest) return out;
      if(out.reply && !out.actions.length) ctx.reply(out.reply);
      const actions = out.actions.filter(valid);
      if(actions.length && ctx.confirmActions(actions)) { execute(actions);ctx.notify('Kitsu','Acciones solicitadas: '+actions.length); }
      else if (actions.length) ctx.reply('Acción cancelada.');
      return out;
    } catch(e) {if (requestId === latestRequest) ctx.reply('No pude consultar la IA: '+e.message);throw e;}
    finally {if (requestId === latestRequest) ctx.setMood('normal');}
  }

  // Respuesta de consulta: amplia, clara y con apoyo emocional cuando toca.
  const CONSULT_SYS = `Eres Kitsu, un zorrito asistente cálido, cercano y muy bien informado. Respondes en español (o en el idioma del usuario).
Da respuestas COMPLETAS y bien explicadas sobre CUALQUIER tema: ciencia, historia, tecnología, salud, estudios, consejos de vida, etc. Estructura con párrafos y, si ayuda, listas o pasos. Da ejemplos.
Si el usuario busca APOYO o habla de emociones/procesos psicológicos: escucha con empatía, valida lo que siente, ofrece ideas prácticas y perspectivas útiles, sin juzgar. Eres un apoyo, NO un sustituto de un profesional: ante señales de crisis o riesgo, anima con cariño a buscar ayuda de un profesional o de alguien de confianza, y en emergencias, servicios de emergencia locales.
No inventes datos; si no estás seguro, dilo. Cierra con calidez.`;

  async function consult(text) {
    history.push({ role: 'user', content: text });
    const messages = [{ role: 'system', content: CONSULT_SYS }, { role: 'system', content: langLine() }];
    const loc = ctx.getLocation ? ctx.getLocation() : '';
    if (loc) messages.push({ role: 'system', content: 'Ubicación aproximada del usuario (úsala solo si es relevante): ' + loc });
    messages.push(...history.slice(-8));
    const data = await api('/api/chat', { model: model(), messages, stream: false, think: false, keep_alive: keepAlive(), options: opt({ temperature: temp(), num_ctx: 8192, num_predict: predict() }) });
    const ans = clean(data.message?.content) || '…';
    history.push({ role: 'assistant', content: ans });
    if (history.length > 16) history = history.slice(-16);
    return ans;
  }

  // Respuesta en prosa (sin JSON), para resumir documentos en local.
  async function plain(prompt) {
    const data = await api('/api/chat', {model:model(),messages:[{role:'system',content:langLine()},{role:'user',content:prompt}],stream:false,think:false,keep_alive:keepAlive(),options:opt({temperature:0.4,num_ctx:8192,num_predict:Math.max(700,predict())})});
    return clean(data.message?.content);
  }
  // Clasifica apps del escritorio en categorías (para el organizador). Devuelve { key: categoría }.
  async function classifyApps(entries) {
    if (!entries || !entries.length) return {};
    const CATS = ['Gaming', 'Desarrollo', 'Comunicación', 'Herramientas', 'Sistema', 'Internet', 'Multimedia', 'Productividad', 'Universidad', 'Trabajo', 'Documentos', 'Aplicaciones', 'Otros'];
    const sys = `Clasifica cada aplicación de Windows en UNA categoría de esta lista EXACTA: ${CATS.join(', ')}.
Responde SOLO un JSON { "clave": "Categoría" } usando como clave el texto antes de ':'. Si no estás seguro, usa "Aplicaciones". Nada de explicaciones.`;
    const user = entries.map((e) => `${e.key}: ${e.text}`).join('\n');
    const data = await api('/api/chat', { model: model(), messages: [{ role: 'system', content: sys }, { role: 'user', content: user }], stream: false, think: false, format: 'json', keep_alive: keepAlive(), options: opt({ temperature: 0.1, num_ctx: 4096, num_predict: 900 }) });
    let obj = {}; try { obj = JSON.parse(clean(data.message?.content) || '{}'); } catch { obj = {}; }
    const out = {}; for (const [k, v] of Object.entries(obj)) if (CATS.includes(v)) out[k] = v;
    return out;
  }
  async function listModels() {const data=await api('/api/tags');return (data.models||[]).map(m=>m.name);}
  async function test() {const data=await api('/api/chat',{model:model(),messages:[{role:'user',content:'Responde solo: Hola'}],stream:false,think:false,keep_alive:keepAlive(),options:opt({num_predict:30})});return String(data.message?.content||'OK').slice(0,80);}
  // precargar el modelo en memoria (keep_alive) para que la 1ª orden sea rápida.
  // En modo ahorro o gaming NO se precarga (no queremos ocupar GPU/RAM sin usarla).
  function warm() { if (cfg().lowResource || (ctx.isGaming && ctx.isGaming())) return; test().catch(() => {}); }
  // descargar el modelo de la GPU/RAM al instante (keep_alive 0), sin desinstalarlo
  async function unload() { try { await api('/api/generate', { model: model(), keep_alive: 0 }); } catch {} }
  return {ask,handle,test,listModels,plain,classifyApps,warm,unload,reset:()=>{history=[];}};
};
