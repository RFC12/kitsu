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
  h = h.replace(/<a [^>]*href="([^"#][^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, (m, u, c) => { const t = c.replace(/<[^>]+>/g, '').trim(); return t ? `${t} (${u})` : ''; });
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

function createWeb(opts = {}) {
  async function web_search({ query, max_results = 8 }) {
    if (!query) throw new Error('Falta "query".');
    const r = await get('https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query), 20000, opts.signal);
    const out = [];
    const re = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
    const hits = []; let m;
    while ((m = re.exec(r.body))) hits.push({ href: m[1], title: m[2], end: re.lastIndex });
    for (let i = 0; i < hits.length && out.length < Math.min(15, max_results); i++) {
      const h = hits[i];
      let url = decode(h.href);
      const u = /[?&]uddg=([^&]+)/.exec(url); if (u) url = decodeURIComponent(u[1]);
      if (/duckduckgo\.com\/y\.js|ad_provider|ad_domain/.test(url)) continue;
      const seg = r.body.slice(h.end, i + 1 < hits.length ? hits[i + 1].end : h.end + 4000);
      const sn = /class="result__snippet"[^>]*>([\s\S]*?)<\/(a|div|td)>/.exec(seg);
      out.push({ title: decode(h.title.replace(/<[^>]+>/g, '')).trim(), url, snippet: decode((sn ? sn[1] : '').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim() });
    }
    if (opts.onEvent) opts.onEvent({ type: 'web', what: 'search', query, count: out.length });
    if (!out.length) return { ok: true, text: 'Sin resultados para "' + query + '" (o el buscador no respondió). Prueba otras palabras.' };
    return { ok: true, text: out.map((x, i) => `${i + 1}. ${x.title}\n   ${x.url}\n   ${x.snippet}`).join('\n') };
  }
  async function fetch_url({ url, max_chars = 12000 }) {
    if (!/^https?:\/\//i.test(url || '')) throw new Error('URL no válida (debe empezar por http:// o https://).');
    if (/^https?:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1)/i.test(url)) throw new Error('Por seguridad, fetch_url no abre direcciones de tu red local.');
    const r = await get(url, 25000, opts.signal);
    let text = /html/i.test(r.type) ? htmlToText(r.body) : r.body;
    if (/^\s*[{[]/.test(text) && /json/i.test(r.type)) { try { text = JSON.stringify(JSON.parse(text), null, 1); } catch (e) {} }
    if (opts.onEvent) opts.onEvent({ type: 'web', what: 'fetch', url: r.url, status: r.status });
    return { ok: r.status < 400, text: `[${r.status}] ${r.url}\n\n` + clip(text, Math.min(40000, Math.max(2000, +max_chars || 12000))) };
  }
  return { web_search, fetch_url };
}

module.exports = { createWeb, htmlToText };
