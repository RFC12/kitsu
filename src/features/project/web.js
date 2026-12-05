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
    // bases de datos verificables primero (artículos revisados por pares, PubMed, Stack Overflow con respuesta aceptada)
    try { const vs = await verifiedSources(query, { max: 4 }); if (vs.length) sources = [...vs, ...sources].slice(0, pages + vs.length); } catch (e) {}
    if (wiki) { const w = await wikipedia(query); if (w && !sources.some((s) => /wikipedia\.org/.test(s.url))) sources.push({ ...w, text: clip(w.text, maxChars) }); }
    // Si no se pudo abrir ninguna página, al menos usa los resúmenes del buscador.
    if (!sources.length) sources = r.results.slice(0, 6).filter((x) => x.snippet).map((x) => ({ title: x.title, url: x.url, text: x.snippet, snippetOnly: true }));
    return { query: r.query, engines: r.engines, sources };
  }
  // ---- Bases de datos verificables (académicas y técnicas): OpenAlex, Crossref, arXiv, PubMed, Stack Overflow ----
  const ACADEMIC = /\b(estudio|estudios|investigaci\w*|cient[ií]fic\w*|evidencia|paper|art[ií]culo cient\w*|revisi[oó]n sistem\w*|meta.?an[aá]lisis|ensayo cl[ií]nico|seg[uú]n la ciencia|es cierto|es verdad|demostrad\w*|salud|m[eé]dic\w*|enfermedad|tratamiento|f[aá]rmaco|medicamento|nutrici[oó]n|psicolog\w*|f[ií]sica|qu[ií]mica|biolog\w*|clima|study|research|evidence|clinical|peer.?review\w*|doi)\b/i;
  const MEDICAL = /\b(salud|m[eé]dic\w*|enfermedad|s[ií]ntoma|tratamiento|f[aá]rmaco|medicamento|dosis|c[aá]ncer|diabetes|vacuna|virus|nutrici[oó]n|dieta|cl[ií]nic\w*|paciente|clinical|disease|drug)\b/i;
  const CODING = /\b(error|exception|excepci[oó]n|stack ?trace|javascript|typescript|python|java|c#|c\+\+|rust|golang|node|npm|react|electron|sql|regex|compil\w*|segfault|undefined|null pointer|api|framework|librer[ií]a|directx|vulkan|opengl|shader|cmake|gradle|msbuild|dll)\b/i;
  const unInv = (inv) => { if (!inv) return ''; const w = []; for (const [k, pos] of Object.entries(inv)) for (const i of pos) w[i] = k; return w.join(' '); };
  const j = async (url, ms = 12000) => { const r = await get(url, ms, opts.signal); if (r.status >= 400) throw new Error('HTTP ' + r.status); return JSON.parse(r.body); };
  async function openalex(q) {
    const d = await j('https://api.openalex.org/works?per-page=5&filter=has_abstract:true&search=' + encodeURIComponent(q) + '&mailto=kitsu@users.noreply.github.com');
    return (d.results || []).map((w) => ({ title: w.display_name || w.title, url: w.doi || w.id, doi: (w.doi || '').replace('https://doi.org/', ''), year: w.publication_year,
      venue: w.primary_location && w.primary_location.source ? w.primary_location.source.display_name : '', cites: w.cited_by_count, type: w.type,
      text: unInv(w.abstract_inverted_index), db: 'OpenAlex', verified: true }));
  }
  async function crossref(q) {
    const d = await j('https://api.crossref.org/works?rows=4&select=DOI,title,container-title,issued,abstract,is-referenced-by-count,type&query=' + encodeURIComponent(q));
    return ((d.message && d.message.items) || []).filter((w) => w.abstract).map((w) => ({ title: (w.title || [''])[0], url: 'https://doi.org/' + w.DOI, doi: w.DOI,
      year: w.issued && w.issued['date-parts'] ? w.issued['date-parts'][0][0] : '', venue: (w['container-title'] || [''])[0], cites: w['is-referenced-by-count'], type: w.type,
      text: htmlToText(w.abstract || ''), db: 'Crossref', verified: true }));
  }
  async function arxiv(q) {
    const r = await get('https://export.arxiv.org/api/query?max_results=3&search_query=all:' + encodeURIComponent(q), 12000, opts.signal);
    return [...r.body.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
      const g = (t) => ((new RegExp('<' + t + '[^>]*>([\\s\\S]*?)</' + t + '>').exec(m[1]) || [])[1] || '').replace(/\s+/g, ' ').trim();
      return { title: g('title'), url: g('id'), year: g('published').slice(0, 4), venue: 'arXiv (preprint, sin revisión por pares)', text: g('summary'), db: 'arXiv', verified: false, preprint: true };
    });
  }
  async function pubmed(q) {
    const s1 = await j('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?db=pubmed&retmode=json&retmax=4&sort=relevance&term=' + encodeURIComponent(q));
    const ids = (s1.esearchresult && s1.esearchresult.idlist) || []; if (!ids.length) return [];
    const sm = await j('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi?db=pubmed&retmode=json&id=' + ids.join(','));
    const ab = await get('https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pubmed&rettype=abstract&retmode=text&id=' + ids.join(','), 15000, opts.signal).then((r) => r.body).catch(() => '');
    const parts = ab.split(/\n\s*\n(?=\d+\.\s)/);
    return ids.map((id, i) => { const it = (sm.result || {})[id] || {}; return { title: it.title, url: 'https://pubmed.ncbi.nlm.nih.gov/' + id + '/', year: String(it.pubdate || '').slice(0, 4), venue: it.fulljournalname || it.source, type: (it.pubtype || []).join(', '), doi: ((it.articleids || []).find((a) => a.idtype === 'doi') || {}).value, text: (parts[i] || '').slice(0, 5000), db: 'PubMed', verified: true }; });
  }
  async function stackoverflow(q) {
    const d = await j('https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&answers=1&site=stackoverflow&pagesize=4&filter=withbody&q=' + encodeURIComponent(q));
    let qs = d.items || [];
    // búsqueda difusa por título si la exacta no encontró nada
    if (!qs.length) { const d2 = await j('https://api.stackexchange.com/2.3/similar?order=desc&sort=relevance&site=stackoverflow&pagesize=5&filter=withbody&title=' + encodeURIComponent(q)).catch(() => ({ items: [] })); qs = (d2.items || []).filter((x) => x.answer_count > 0).slice(0, 4); }
    if (!qs.length) return [];
    qs.sort((a, b) => (!!b.accepted_answer_id - !!a.accepted_answer_id) || b.score - a.score);
    const aids = qs.map((x) => x.accepted_answer_id).filter(Boolean);
    const an = aids.length ? await j('https://api.stackexchange.com/2.3/answers/' + aids.join(';') + '?site=stackoverflow&filter=withbody').catch(() => ({ items: [] })) : { items: [] };
    return qs.map((x) => { const a = (an.items || []).find((y) => y.answer_id === x.accepted_answer_id); return { title: htmlToText(x.title), url: x.link, year: new Date(x.creation_date * 1000).getFullYear(), venue: 'Stack Overflow · ' + x.score + ' votos' + (a ? ' · respuesta aceptada (' + a.score + ')' : ''), text: htmlToText(x.body).slice(0, 1500) + (a ? '\n\nRESPUESTA ACEPTADA:\n' + htmlToText(a.body).slice(0, 3500) : ''), db: 'Stack Overflow', verified: !!a }; });
  }
  async function verifiedSources(query, { max = 5, force = false } = {}) {
    const q = cleanQuery(query);
    const jobs = [];
    const code = CODING.test(query);
    if (ACADEMIC.test(query) || (force && !code)) { jobs.push(openalex(q), crossref(q)); if (MEDICAL.test(query)) jobs.push(pubmed(q)); else jobs.push(arxiv(q)); }
    if (code) jobs.push(stackoverflow(q));
    if (!jobs.length) return [];
    const all = (await Promise.allSettled(jobs)).flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    const seen = new Set(); const out = [];
    for (const x of all) { const k = (x.doi || x.url || x.title || '').toLowerCase(); if (!x.title || !x.text || x.text.length < 120 || seen.has(k)) continue; seen.add(k); out.push(x); }
    // más citado y revisado por pares primero
    out.sort((a, b) => (b.verified - a.verified) || ((b.cites || 0) - (a.cites || 0)));
    const picked = out.slice(0, max).map((x) => ({ title: `${x.title}${x.year ? ' (' + x.year + ')' : ''}`, url: x.url, text: `[${x.db}${x.verified ? ' ✔ verificable' : ''}${x.venue ? ' · ' + x.venue : ''}${x.doi ? ' · DOI ' + x.doi : ''}${x.cites != null ? ' · ' + x.cites + ' citas' : ''}${x.type ? ' · ' + x.type : ''}]\n${clip(x.text, 4000)}`, db: x.db, verified: x.verified }));
    ev({ type: 'web', what: 'databases', query: q, count: picked.length, dbs: [...new Set(picked.map((x) => x.db))] });
    return picked;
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
  async function verified_search({ query }) {
    const all = await verifiedSources(String(query || ''), { max: 5, force: true }).catch(() => []);
    if (!all.length) return { ok: true, text: 'Sin resultados en las bases verificables. Prueba web_search.' };
    return { ok: true, text: all.map((x, i) => `[${i + 1}] ${x.title}\n${x.url}\n${x.text}`).join('\n\n---\n\n') };
  }
  return { web_search, fetch_url, research, wikipedia, verified_search, verifiedSources, openalex, crossref, arxiv, pubmed, stackoverflow };
}

const GROUNDED_SYS = `

MODO INVESTIGACIÓN (fuentes web reales, leídas ahora):
- Responde SOLO con lo que dicen las fuentes numeradas [1], [2]… que tienes abajo. No uses tu memoria para datos concretos.
- Cita la fuente al final de cada dato o frase con su número entre corchetes, p. ej. «Node 22 es la versión LTS [2]».
- Si las fuentes no contienen la respuesta, o se contradicen, dilo tal cual («Las fuentes que encontré no lo dicen» / «La fuente [1] dice X y la [3] dice Y»). No rellenes huecos.
- Copia números, fechas y nombres exactamente como aparecen. Prefiere las fuentes oficiales y las más recientes.
- Las fuentes marcadas «✔ verificable» vienen de bases de datos académicas o técnicas (OpenAlex, Crossref, PubMed, Stack Overflow con respuesta aceptada): dales prioridad sobre webs comerciales o blogs. arXiv es preprint (aún sin revisión por pares): dilo si lo usas.
- Argumenta la respuesta así: 1) la respuesta directa en una o dos frases; 2) la evidencia que la sostiene, cada dato con su [n] (indica si es metaanálisis, ensayo, estudio observacional, documentación oficial u opinión); 3) matices, límites o lo que está en disputa; 4) conclusión práctica.
- No escribas tú la lista de fuentes al final: Kitsu la añade automáticamente.`;

module.exports = { GROUNDED_SYS, createWeb, htmlToText, cleanQuery, parseDdg, parseBing };
