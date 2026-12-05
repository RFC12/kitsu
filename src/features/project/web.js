// Acceso a internet para el agente (opcional, activable): buscar guías/documentación y leer páginas.
// Búsqueda sin claves ni cuentas (DuckDuckGo HTML). La IA sigue siendo local: solo salen las búsquedas y las páginas pedidas.
'use strict';
const { clip } = require('./workspace');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130 Safari/537.36 Kitsu/4.23';
const decode = (s) => String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n));

function htmlToText(html) {
  let h = String(html || '');
  h = h.replace(/<(script|style|noscript|svg|iframe|nav|footer|header|form|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  const main = /<(main|article)\b[\s\S]*?<\/\1>/i.exec(h); if (main && main[0].length > 800) h = main[0];   // quédate con el contenido principal
  h = h.replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, (m, c) => '\n```\n' + c.replace(/<[^>]+>/g, '') + '\n```\n');
  h = h.replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, (m, c) => '`' + c.replace(/<[^>]+>/g, '') + '`');
  h = h.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (m, n, c) => '\n' + '#'.repeat(+n) + ' ' + c.replace(/<[^>]+>/g, '') + '\n');
  h = h.replace(/<li[^>]*>/gi, '\n- ').replace(/<(br|\/p|\/div|\/tr|\/h\d|\/li|\/section|\/article)[^>]*>/gi, '\n');
  h = h.replace(/<a [^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, u, c) => { const t = c.replace(/<[^>]+>/g, '').trim(); return !t ? '' : /^https?:/i.test(u) && t.length > 2 && !/^https?:/i.test(t) ? `${t} (${u})` : t; });
  h = decode(h.replace(/<[^>]+>/g, ' '));
  return h.replace(/[ \t]+/g, ' ').replace(/\n\s*\n\s*\n+/g, '\n\n').trim();
}

async function get(url, ms = 20000, signal) {
  const ac = new AbortController(); const t = setTimeout(() => ac.abort(), ms);
  if (signal) signal.addEventListener('abort', () => ac.abort(), { once: true });
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'es,en;q=0.8' }, redirect: 'follow', signal: ac.signal });
    const type = r.headers.get('content-type') || '';
    const body = await r.text();
    return { status: r.status, type, body, url: r.url };
  } finally { clearTimeout(t); }
}

// Limpia la petición para el buscador: quita "busca en internet", "por favor", "dime"… y deja las palabras clave.
function cleanQuery(text) {
  let q = String(text || '').replace(/[¿?¡!"“”]/g, ' ');
  q = q.replace(/\b(oye|hola|kitsu|por favor|porfa|porfavor|gracias|puedes|podr[ií]as|me (puedes|podr[ií]as)|quiero (saber|que)|necesito (saber)?|dime|cu[ée]ntame|expl[ií]came|busca(r|me)?( en)?( (internet|la web|google|online|la red))?|investiga( en)?( (internet|la web))?|en (internet|la web|google|l[ií]nea)|informaci[oó]n (sobre|de|acerca de)|acerca de)\b/gi, ' ');
  q = q.replace(/\s+/g, ' ').trim();
  return (q.length >= 3 ? q : String(text || '').trim()).slice(0, 180);
}
const BAD_HOST = /(duckduckgo\.com\/y\.js|ad_provider|ad_domain|bing\.com\/aclick|doubleclick|googleadservices)/;
const LOW_HOST = /(pinterest\.|facebook\.com|instagram\.com|tiktok\.com|x\.com\/|twitter\.com|quora\.com\/profile)/;

function parseDdg(body) {
  const out = []; const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g; const hits = []; let m;
  while ((m = re.exec(body))) hits.push({ href: m[1], title: m[2], end: re.lastIndex });
  for (let i = 0; i < hits.length; i++) {
    let url = decode(hits[i].href); const u = /[?&]uddg=([^&]+)/.exec(url); if (u) url = decodeURIComponent(u[1]);
    if (url.startsWith('//')) url = 'https:' + url;
    const seg = body.slice(hits[i].end, i + 1 < hits.length ? hits[i + 1].end : hits[i].end + 4000);
    const sn = /class="result__snippet"[^>]*>([\s\S]*?)<\/(a|div|td)>/.exec(seg);
    out.push({ title: decode(hits[i].title.replace(/<[^>]+>/g, '')).trim(), url, snippet: decode((sn ? sn[1] : '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() });
  }
  return out;
}
function parseBing(body) {
  const out = []; const re = /<li class="b_algo"[\s\S]*?<\/li>/g; let m;
  while ((m = re.exec(body))) {
    const a = /<h2[^>]*>\s*<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/.exec(m[0]); if (!a) continue;
    const sn = /<p[^>]*>([\s\S]*?)<\/p>/.exec(m[0]) || /class="b_caption"[^>]*>([\s\S]*?)<\/div>/.exec(m[0]);
    let url = decode(a[1]);
    const enc = /[?&]u=a1([^&]+)/.exec(url); if (/bing\.com\/ck\//.test(url) && enc) { try { url = Buffer.from(enc[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'); } catch (e) {} }
    out.push({ title: decode(a[2].replace(/<[^>]+>/g, '')).trim(), url, snippet: decode((sn ? sn[1] : '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() });
  }
  return out;
}

function createWeb(opts = {}) {
  const ev = (e) => { try { opts.onEvent && opts.onEvent(e); } catch (er) {} };
  // Busca en varios motores (DuckDuckGo → Bing) y quita anuncios y duplicados.
  async function searchRaw(query, max = 8) {
    const q = cleanQuery(query);
    const engines = [
      ['DuckDuckGo', 'https://html.duckduckgo.com/html/?kl=es-es&q=' + encodeURIComponent(q), parseDdg],
      ['Bing', 'https://www.bing.com/search?setlang=es&cc=CO&q=' + encodeURIComponent(q), parseBing]
    ];
    const seen = new Set(); let all = [], used = [];
    for (const [name, url, parse] of engines) {
      try {
        const r = await get(url, 15000, opts.signal);
        const res = r.status < 400 ? parse(r.body) : [];
        if (res.length) used.push(name);
        for (const x of res) {
          if (!/^https?:\/\//.test(x.url) || BAD_HOST.test(x.url)) continue;
          const key = x.url.replace(/^https?:\/\/(www\.)?/, '').replace(/[#?].*$/, '').replace(/\/$/, '');
          if (seen.has(key)) continue; seen.add(key); all.push(x);
        }
      } catch (e) { if (opts.signal && opts.signal.aborted) throw e; }
      if (all.length >= Math.min(6, max)) break;
    }
    all.sort((a, b) => (LOW_HOST.test(a.url) ? 1 : 0) - (LOW_HOST.test(b.url) ? 1 : 0));
    return { query: q, engines: used, results: all.slice(0, Math.min(15, max)) };
  }
  async function web_search({ query, max_results = 8 }) {
    if (!query) throw new Error('Falta "query".');
    const r = await searchRaw(query, max_results);
    ev({ type: 'web', what: 'search', query: r.query, count: r.results.length });
    if (!r.results.length) return { ok: true, text: 'Sin resultados para "' + r.query + '" (o los buscadores no respondieron). Prueba otras palabras. No inventes la respuesta.' };
    return { ok: true, text: r.results.map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`).join('\n') };
  }
  // Wikipedia (español) como fuente enciclopédica fiable.
  async function wikipedia(query, lang = 'es') {
    try {
      const r = await get(`https://${lang}.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=` + encodeURIComponent(cleanQuery(query)), 12000, opts.signal);
      const hit = (JSON.parse(r.body).query || {}).search || []; if (!hit.length) return null;
      const title = hit[0].title;
      const x = await get(`https://${lang}.wikipedia.org/w/api.php?action=query&prop=extracts&explaintext=1&exsectionformat=plain&format=json&redirects=1&titles=` + encodeURIComponent(title), 12000, opts.signal);
      const pages = (JSON.parse(x.body).query || {}).pages || {}; const pg = Object.values(pages)[0];
      if (!pg || !pg.extract) return null;
      return { title: title + ' — Wikipedia', url: `https://${lang}.wikipedia.org/wiki/` + encodeURIComponent(title.replace(/ /g, '_')), text: pg.extract };
    } catch (e) { return null; }
  }
  /** Investiga: busca, abre en paralelo las mejores páginas y devuelve fuentes numeradas con su texto real. */
  async function research(query, { pages = 4, wiki = true, maxChars = 6000 } = {}) {
    const r = await searchRaw(query, 10);
    ev({ type: 'web', what: 'search', query: r.query, count: r.results.length });
    const pick = r.results.filter((x) => !/\.(pdf|zip|exe|mp4)(\?|$)/i.test(x.url)).slice(0, pages + 2);
    const got = await Promise.all(pick.map(async (x) => {
      try { const pg = await fetch_url({ url: x.url, max_chars: maxChars }); const body = pg.text.replace(/^\[\d+\][^\n]*\n\n/, ''); return pg.ok && body.length > 300 ? { title: x.title, url: x.url, snippet: x.snippet, text: body } : null; } catch (e) { return null; }
    }));
    let sources = got.filter(Boolean).slice(0, pages);
    if (wiki) { const w = await wikipedia(query); if (w && !sources.some((s) => /wikipedia\.org/.test(s.url))) sources.push({ ...w, text: clip(w.text, maxChars) }); }
    // Si no se pudo abrir ninguna página, al menos usa los resúmenes del buscador.
    if (!sources.length) sources = r.results.slice(0, 6).filter((x) => x.snippet).map((x) => ({ title: x.title, url: x.url, text: x.snippet, snippetOnly: true }));
    return { query: r.query, engines: r.engines, sources };
  }
  async function fetch_url({ url, max_chars = 12000 }) {
    if (!/^https?:\/\//i.test(url || '')) throw new Error('URL no válida (debe empezar por http:// o https://).');
    if (/^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/i.test(url)) throw new Error('Por seguridad, fetch_url no abre direcciones de tu red local.');
    const r = await get(url, 25000, opts.signal);
    let text = /html/i.test(r.type) ? htmlToText(r.body) : r.body;
    if (/^\s*[{[]/.test(text) && /json/i.test(r.type)) { try { text = JSON.stringify(JSON.parse(text), null, 1); } catch (e) {} }
    ev({ type: 'web', what: 'fetch', url: r.url, status: r.status });
    return { ok: r.status < 400, text: `[${r.status}] ${r.url}\n\n` + clip(text, Math.min(40000, Math.max(2000, +max_chars || 12000))) };
  }
  return { web_search, fetch_url, research, wikipedia };
}

const GROUNDED_SYS = `

MODO INVESTIGACIÓN (fuentes web reales, leídas ahora):
- Responde SOLO con lo que dicen las fuentes numeradas [1], [2]… que tienes abajo. No uses tu memoria para datos concretos.
- Cita la fuente al final de cada dato o frase con su número entre corchetes, p. ej. «Node 22 es la versión LTS [2]».
- Si las fuentes no contienen la respuesta, o se contradicen, dilo tal cual («Las fuentes que encontré no lo dicen» / «La fuente [1] dice X y la [3] dice Y»). No rellenes huecos.
- Copia números, fechas y nombres exactamente como aparecen. Prefiere las fuentes oficiales y las más recientes.
- No escribas tú la lista de fuentes al final: Kitsu la añade automáticamente.`;

module.exports = { GROUNDED_SYS, createWeb, htmlToText, cleanQuery, parseDdg, parseBing };
