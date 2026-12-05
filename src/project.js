// Kitsu · Modo Proyecto — interfaz
'use strict';
const K = window.kitsu;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GB = 1024 ** 3;
const fmtB = (b) => (!b ? '—' : b >= GB ? (b / GB).toFixed(b >= 10 * GB ? 0 : 1) + ' GB' : Math.round(b / 1024 ** 2) + ' MB');
const fmtMs = (ms) => (ms < 1000 ? ms + ' ms' : ms < 60000 ? (ms / 1000).toFixed(1) + ' s' : Math.floor(ms / 60000) + ' min ' + Math.round((ms % 60000) / 1000) + ' s');
const ago = (t) => { const d = (Date.now() - t) / 1000; return d < 60 ? 'ahora' : d < 3600 ? Math.floor(d / 60) + ' min' : d < 86400 ? Math.floor(d / 3600) + ' h' : new Date(t).toLocaleDateString(); };

async function call(method, args) {
  const r = await K.invoke('pj:call', { method, args });
  if (!r || !r.ok) throw new Error((r && r.error) || 'Error');
  return r.data;
}
function toast(text, bad) { const t = $('#toast'); t.textContent = text; t.className = 'toast' + (bad ? ' bad' : ''); t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), 4200); }

const S = { projects: [], pid: null, tid: null, thread: null, mode: 'agent', attachments: [], running: false, settings: {}, models: null, hw: null, chosenColor: '', live: null, changes: new Map(), web: false };
const COLORS = ['#ff8a3d', '#9b7bff', '#22c1a5', '#f2c94c', '#ef5da8', '#4aa3ff', '#7ddc6b', '#ff6b6b'];

// ---------------- Markdown seguro ----------------
function md(src) {
  const blocks = [];
  let s = String(src || '').replace(/```(\w*)\n?([\s\S]*?)```/g, (m, lang, code) => { blocks.push(`<pre><button class="copy">Copiar</button><code data-lang="${esc(lang)}">${esc(code.replace(/\n$/, ''))}</code></pre>`); return `\u0000${blocks.length - 1}\u0000`; });
  s = esc(s);
  const inline = (t) => t.replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<i>$2</i>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" data-ext>$1</a>').replace(/(^|\s)(https?:\/\/[^\s<]+)/g, '$1<a href="$2" data-ext>$2</a>')
    .replace(/\[(\d{1,2}(?:\s*[,–-]\s*\d{1,2})*)\](?!\()/g, '<sup class="cite">$1</sup>');
  const lines = s.split('\n'); const out = []; let list = null, para = [];
  const flushP = () => { if (para.length) { out.push('<p>' + inline(para.join('<br>')) + '</p>'); para = []; } };
  const flushL = () => { if (list) { out.push(`<${list.t}>` + list.items.map((i) => '<li>' + inline(i) + '</li>').join('') + `</${list.t}>`); list = null; } };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if (/^\u0000\d+\u0000$/.test(l.trim())) { flushP(); flushL(); out.push(l.trim()); continue; }
    if ((m = /^(#{1,4})\s+(.*)/.exec(l))) { flushP(); flushL(); const n = Math.min(3, m[1].length); out.push(`<h${n}>${inline(m[2])}</h${n}>`); continue; }
    if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < lines.length && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1])) {
      flushP(); flushL();
      const row = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = row(l); i++; const body = [];
      while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) body.push(row(lines[++i]));
      out.push('<table><tr>' + head.map((h) => '<th>' + inline(h) + '</th>').join('') + '</tr>' + body.map((r) => '<tr>' + r.map((c) => '<td>' + inline(c) + '</td>').join('') + '</tr>').join('') + '</table>');
      continue;
    }
    if ((m = /^\s*[-*•]\s+(.*)/.exec(l))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)/.exec(l))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(m[1]); continue; }
    if ((m = /^&gt;\s?(.*)/.exec(l))) { flushP(); flushL(); out.push('<blockquote>' + inline(m[1]) + '</blockquote>'); continue; }
    if (!l.trim()) { flushP(); flushL(); continue; }
    flushL(); para.push(l);
  }
  flushP(); flushL();
  return out.join('').replace(/\u0000(\d+)\u0000/g, (m, n) => blocks[+n]);
}
document.addEventListener('click', (e) => {
  const c = e.target.closest('.copy'); if (c) { const code = c.parentElement.querySelector('code'); navigator.clipboard.writeText(code.textContent); c.textContent = '¡Copiado!'; setTimeout(() => (c.textContent = 'Copiar'), 1200); }
  const a = e.target.closest('a[data-ext]'); if (a) { e.preventDefault(); call('openExternal', { url: a.href }).catch(() => {}); }
});

// ---------------- Diseños: vista previa en vivo ----------------
const DESIGNS = [];
function designHtml(text) {
  const m = /```(?:html|svg)\s*\n([\s\S]*?)```/i.exec(String(text || ''));
  if (!m) return '';
  let code = m[1].trim();
  if (/^<svg[\s>]/i.test(code)) code = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;height:100%;display:grid;place-items:center;background:#f4f5f7}svg{max-width:92%;max-height:92%}</style>${code}`;
  const i = DESIGNS.push(code) - 1;
  return `<div class="design" data-d="${i}"><div class="dh"><span>🎨</span><b>Vista previa del diseño</b><span class="seg2"><button data-dw="100%" class="on">🖥️</button><button data-dw="420px">📱</button></span><button class="ghost sm" data-dbig>⤢ Ampliar</button><button class="ghost sm" data-dcopy>Copiar código</button><button class="primary sm" data-dsave>Guardar HTML</button></div><iframe sandbox="" referrerpolicy="no-referrer" srcdoc="${esc(code)}"></iframe></div>`;
}
document.addEventListener('click', async (e) => {
  const box = e.target.closest('.design'); if (!box) return;
  const code = DESIGNS[+box.dataset.d];
  if (e.target.closest('[data-dbig]')) { box.classList.toggle('big'); e.target.textContent = box.classList.contains('big') ? '✕ Cerrar' : '⤢ Ampliar'; }
  if (e.target.closest('[data-dcopy]')) { navigator.clipboard.writeText(code); toast('Código copiado'); }
  if (e.target.closest('[data-dsave]')) { const f = await call('saveDesign', { html: code, name: 'diseño-kitsu' }).catch((er) => toast(er.message, true)); if (f) toast('Guardado: ' + f); }
  const w = e.target.closest('[data-dw]'); if (w) { box.querySelectorAll('[data-dw]').forEach((b) => b.classList.toggle('on', b === w)); const fr = box.querySelector('iframe'); fr.style.width = w.dataset.dw; fr.style.margin = w.dataset.dw === '100%' ? '0' : '0 auto'; }
});

// ---------------- Diff ----------------
function diffHtml(text, maxLines = 900) {
  if (!text) return '<div class="empty">Sin cambios.</div>';
  const out = []; let n = 0, file = '';
  for (const l of String(text).split('\n')) {
    if (++n > maxLines) { out.push('<div class="l h">… diff recortado …</div>'); break; }
    if (l.startsWith('diff --git')) continue;
    if (l.startsWith('--- ')) { file = l.slice(4).replace(/^a\//, ''); continue; }
    if (l.startsWith('+++ ')) { const f = l.slice(4).replace(/^b\//, ''); out.push(`<div class="f"><span>${esc(f === '/dev/null' ? file + ' (borrado)' : f)}</span></div>`); continue; }
    if (/^(index |new file|deleted file|similarity|rename )/.test(l)) continue;
    const cls = l.startsWith('@@') ? 'h' : l.startsWith('+') ? 'a' : l.startsWith('-') ? 'd' : '';
    out.push(`<div class="l ${cls}">${esc(l) || ' '}</div>`);
  }
  return '<div class="diff">' + out.join('') + '</div>';
}

// ---------------- Proyectos y conversaciones ----------------
function renderProjects() {
  const f = $('#projFilter').value.trim().toLowerCase();
  const list = S.projects.filter((p) => !f || p.name.toLowerCase().includes(f) || (p.folder || '').toLowerCase().includes(f));
  $('#projectList').innerHTML = list.map((p) => `<div class="pitem ${p.id === S.pid ? 'on' : ''}" data-id="${p.id}"><span class="sw" style="background:${esc(p.color)}">${esc((p.name || '?')[0].toUpperCase())}</span><div class="meta"><div class="nm">${esc(p.name)}</div><div class="sub">${esc(p.folder || 'Sin carpeta · solo chat')}</div></div></div>`).join('') || '<div class="empty">Crea tu primer proyecto con ＋</div>';
}
async function selectProject(pid) {
  S.pid = pid; S.tid = null; S.thread = null; S.changes.clear();
  localStorage.setItem('pj:last', pid);
  renderProjects();
  const p = cur();
  $('#crumb').textContent = p ? (p.folder || p.name) : '';
  await renderThreads();
  renderFeed();
  loadSettingsPane();
  loadFiles();
  if ($('.tab[data-tab="github"]').classList.contains('active')) loadGithub();
}
const cur = () => S.projects.find((p) => p.id === S.pid);
async function renderThreads() {
  if (!S.pid) { $('#threadList').innerHTML = ''; return; }
  const ts = await call('threads', { id: S.pid });
  $('#threadList').innerHTML = ts.map((t) => `<div class="titem ${t.id === S.tid ? 'on' : ''}" data-id="${t.id}"><span>${t.mode === 'chat' ? '💬' : '🤖'}</span><div class="meta"><div class="nm">${esc(t.title)}</div><div class="sub">${ago(t.updated)} · ${t.count} mensajes</div></div><button class="x" data-del="${t.id}" title="Borrar">✕</button></div>`).join('') || '<div class="empty" style="padding:10px">Sin conversaciones todavía</div>';
}
async function openThread(tid) {
  S.tid = tid; S.thread = await call('thread', { id: S.pid, threadId: tid });
  
  await renderThreads(); renderFeed();
}

// ---------------- Feed ----------------
function welcome() {
  const p = cur();
  if (!p) return `<div class="hero"><div class="big">🦊</div><h1>¿En qué te ayudo hoy? <em>100 % local</em></h1><p>Escribe abajo y envía: Kitsu decide si analizar tu documento, diseñar, escribir, investigar en internet o programar, y elige el mejor modelo de tu PC. Sin suscripción ni cobro por token.</p>
  <div class="cards">${[['📄 Analizar un documento', 'Analiza este documento: ¿de qué trata y cuáles son sus puntos clave?'], ['🎨 Diseñar', 'Diseña una tarjeta de presentación moderna para una cafetería llamada Zorro Café'], ['✍️ Crear', 'Escribe un cuento corto sobre un zorro que aprende a programar'], ['🌐 Investigar', 'Busca en internet las novedades de Ollama de este mes y resúmelas'], ['💡 Ideas', 'Dame 10 ideas creativas para lanzar una tienda online'], ['🧑‍💻 Programar', 'Explícame paso a paso cómo crear una API REST en Node.js']].map(([b, t]) => `<div class="sugg" data-text="${esc(t)}"><b>${b}</b><span>${esc(t)}</span></div>`).join('')}</div>
  <div class="pills"><button class="ghost" id="heroNew">📂 Abrir una carpeta de proyecto</button></div></div>`;
  const ex = p.folder ? [
    ['🧪 Arreglar una prueba', 'Encuentra por qué falla esta prueba, corrige el problema y enséñame cómo verificaste el arreglo'],
    ['🗺️ Entender el código', 'Explícame la arquitectura de este proyecto: carpetas, módulos principales y cómo se conectan'],
    ['✨ Mejorar', 'Revisa el proyecto, propón 3 mejoras concretas y aplica la más segura con su prueba'],
    ['🐞 Diagnosticar', 'Ejecuta las pruebas o la compilación, dime qué falla y arréglalo'],
    ['📦 Dependencias', 'Comprueba si faltan dependencias o herramientas para compilar este proyecto e instálalas'],
    ['🔀 GitHub', 'Mira los issues abiertos, elige uno sencillo, resuélvelo en una rama nueva y haz commit']
  ] : [
    ['✍️ Escribir', 'Escríbeme un correo profesional para…'], ['📄 Analizar', 'Resume el documento adjunto y saca los puntos clave'],
    ['💡 Ideas', 'Lluvia de ideas para…'], ['🎓 Aprender', 'Explícame paso a paso…'], ['🌐 Traducir', 'Traduce al inglés este texto:'], ['🧠 Debatir', 'Compara dos enfoques para…']
  ];
  return `<div class="hero"><div class="big">🦊</div><h1>${esc(p.name)}</h1><p>${p.folder ? 'El agente puede leer, editar y ejecutar en <code>' + esc(p.folder) + '</code>. Las acciones destructivas, fuera de la carpeta o de publicación siempre te piden permiso.' : 'Proyecto de chat: adjunta documentos o imágenes y trabaja con tu IA local. Elige una carpeta en Ajustes para programar.'}</p>
  <div class="cards">${ex.map(([b, t]) => `<div class="sugg" data-text="${esc(t)}"><b>${b}</b><span>${esc(t)}</span></div>`).join('')}</div></div>`;
}
function renderFeed() {
  const feed = $('#feed');
  if (!S.thread || !S.thread.messages.length) { feed.innerHTML = welcome(); return; }
  feed.innerHTML = S.thread.messages.map(msgHtml).join('');
  feed.scrollTop = feed.scrollHeight;
}
function msgHtml(m) {
  if (m.role === 'user') {
    return `<div class="msg user"><div class="av">🙂</div><div class="bubble"><div class="who">Tú ${m.mode === 'chat' ? '<span class="chip">💬 chat</span>' : '<span class="chip">🤖 agente</span>'}</div><div class="text">${esc(m.content)}</div>${(m.attachments || []).length ? '<div class="atts">' + m.attachments.map((a) => `<span class="chip ${a.error ? 'bad' : ''}">📎 ${esc(a.name)}</span>`).join('') + '</div>' : ''}</div></div>`;
  }
  const head = `<div class="who"><b>Kitsu</b>${m.route ? `<span class="chip" title="${esc(m.route.why + ' · ' + m.route.modelWhy)}">🧭 ${esc(m.route.label)}</span>` : ''}<span class="chip fox">${esc(m.engine ? m.engine.name : m.report ? 'Kitsu Agente' : 'Kitsu Chat')} · ${esc(m.model || '')} · local</span>${m.stats ? `<span class="chip">${(m.stats.tps || 0).toFixed(1)} tok/s · ${fmtMs(m.stats.ms || 0)}</span>` : ''}${m.stats && m.stats.sources && m.stats.sources.length ? `<span class="chip">📚 ${esc(m.stats.sources.slice(0, 3).join(', '))}</span>` : ''}</div>`;
  const think = m.thinking ? `<details class="thinkd" ${getTheme().think === 'open' ? 'open' : ''}><summary>💭 Razonamiento</summary><div class="thinkbox">${esc(m.thinking)}</div></details>` : '';
  const dz = m.report ? '' : designHtml(m.content);
  const pcSteps = m.pc && m.pc.steps && m.pc.steps.length ? `<details class="pcsteps"><summary>🖥️ Lo que revisé en tu PC (${m.pc.steps.length} ${m.pc.steps.length === 1 ? 'paso' : 'pasos'})</summary><div class="list">${m.pc.steps.map((st) => `<div class="li"><span>${ICON[st.name] || '•'}</span><span class="t">${esc(NAME[st.name] || st.name)} <span class="muted sm">${esc(argLine(st.name, st.args))}</span></span><span class="${st.ok === false ? 'badc' : 'okc'}">${st.ok === false ? '✖' : '✔'}</span></div>`).join('')}</div></details>` : '';
  const engBox = m.engine ? `<div class="engbox">${m.engine.diff ? `<details><summary>± Ver los cambios (diff)</summary><div class="md">${md('```diff\n' + m.engine.diff + '\n```')}</div></details>` : ''}<details><summary>▶ Salida completa de ${esc(m.engine.name)} · código ${esc(m.engine.code)}</summary><div class="englog"><span class="cmd">$ ${esc(m.engine.cmd || '')}</span>\n${esc(m.engine.log || '')}</div></details></div>` : '';
  const filesBox = (m.files || []).length ? `<div class="tfiles">${m.files.map((f) => `<div class="tfile">${f.image ? `<img src="${esc(f.image)}" alt="">` : `<div class="ticon">📄</div>`}<div class="tmeta"><b>${esc(f.name)}</b><span class="muted sm">traducido de ${esc(f.from)}${f.partial ? ` · <b>parcial: ${esc(f.partial)}</b>` : ''}</span><div class="row"><button class="primary" data-lopen="${esc(f.path)}">Abrir</button><button class="ghost" data-lreveal="${esc(f.path)}">Mostrar en la carpeta</button></div></div></div>`).join('')}</div>` : '';
  const fpick = m.folderPick ? `<div class="fpick" data-text="${esc(m.folderPick.text)}">${(m.folderPick.candidates || []).map((c) => `<button class="fcand" data-folder="${esc(c.folder || '')}" data-repo="${esc(c.repo || '')}"><span class="fi">${c.repo ? '🐙' : /steam|epic|gog/i.test(c.where) ? '🎮' : '📁'}</span><span class="fm"><b>${esc(c.name)}</b><small>${esc(c.folder || c.repo)} · ${esc(c.where)}</small></span><span class="go">Trabajar aquí →</span></button>`).join('')}<button class="fcand other" data-pick="1"><span class="fi">📂</span><span class="fm"><b>Elegir otra carpeta…</b><small>Cualquier carpeta de tus discos</small></span></button></div><p class="fnote">El agente trabaja dentro de esa carpeta sin pedirte permiso para lo rutinario; borrar, salir de la carpeta o publicar siempre te lo pregunta.</p>` : '';
  if (fpick) return `<div class="msg assistant"><div class="av">${esc(getTheme().avatar || '🦊')}</div><div class="bubble">${head}<div class="md">${md(m.content)}</div>${fpick}</div></div>`;
  const body = filesBox ? `<div class="md">${md(m.content)}</div>` + filesBox : m.engine ? `<div class="md">${md(m.content)}</div>` + engBox : m.report ? reportHtml(m) : pcSteps ? `<div class="md">${md(m.content)}</div>` + pcSteps : dz ? dz + `<div class="md">${md(String(m.content).replace(/```(?:html|svg)\s*\n[\s\S]*?```/i, ''))}</div><details><summary>Ver el código del diseño</summary><div class="md">${md((/```(?:html|svg)\s*\n[\s\S]*?```/i.exec(m.content) || [''])[0])}</div></details>` : `<div class="md">${md(m.content)}</div>`;
  return `<div class="msg assistant"><div class="av">${esc(getTheme().avatar || '🦊')}</div><div class="bubble">${head}${think}${body}</div></div>`;
}
function reportHtml(m) {
  const r = m.report;
  const st = r.status === 'ok' ? (r.verified ? ['ok', '✔ Terminado y verificado'] : ['warn', '✔ Terminado (sin verificación)']) : r.status === 'stopped' ? ['warn', '■ Detenido'] : r.status === 'max-steps' ? ['warn', '⚠ Límite de pasos'] : ['bad', '✖ Error'];
  const last = r.lastCommand;
  const cmds = (r.commands || []).slice(-4).map((c) => `<div class="cmdline"><span class="c" title="${esc(c.command)}">${esc(c.command)}</span><span class="exit ${c.exitCode === 0 ? 'ok' : c.exitCode == null ? 'none' : 'bad'}">salida ${c.exitCode == null ? '—' : c.exitCode}</span><span class="muted sm">${fmtMs(c.ms || 0)}</span></div>`).join('');
  const lastOut = last && last.output ? `<details><summary>Salida real de «${esc(last.command)}»</summary><pre class="out">${esc(last.output.slice(-6000))}</pre></details>` : '';
  const rev = r.review ? `<div class="review"><b>Revisión de ${esc(r.review.model)}:</b> ${r.review.verdict === 'ok' ? '<span class="okc">sin problemas</span>' : r.review.verdict === 'cambios' ? '<span class="badc">pidió cambios</span>' : esc(r.review.verdict)} ${esc(r.review.comment || '')}${r.review.issues && r.review.issues.length ? '<ul>' + r.review.issues.map((i) => '<li>' + esc(i) + '</li>').join('') + '</ul>' : ''}</div>` : '';
  return `<div class="report"><div class="rh"><span class="chip ${st[0]}">${st[1]}</span><span class="title">Informe de la tarea</span><div class="grow"></div><span class="chip">${esc(r.client || 'Kitsu Agente')} · ${esc(r.model)} · ${esc(r.where || 'local')}</span></div>
  <div class="rb"><div class="md">${md(m.content)}</div>
  ${r.verification ? `<div class="md"><p><b>Cómo lo verificó:</b> ${esc(r.verification)}</p></div>` : ''}
  ${cmds}${lastOut}
  <div class="kv"><div><span>Tiempo</span><b>${fmtMs(r.ms || 0)}</b></div><div><span>Velocidad</span><b>${(r.tps || 0).toFixed(1)} tok/s</b></div><div><span>Pasos · herramientas</span><b>${r.steps} · ${r.validCalls}/${r.toolCalls}</b></div><div><span>Archivos cambiados</span><b>${(r.files || []).length}</b></div></div>
  ${rev}
  ${r.diff ? `<details ${r.diff.length < 6000 ? 'open' : ''}><summary>Diff (${(r.files || []).map(esc).join(', ')})</summary>${diffHtml(r.diff)}</details>` : ''}
  ${r.error ? `<pre class="out">${esc(r.error)}</pre>` : ''}</div></div>`;
}

// Mensaje vivo mientras trabaja
function liveStart(ev) {
  S.live = { text: '', think: '', el: null };
  const feed = $('#feed');
  if (feed.querySelector('.hero')) feed.innerHTML = '';
  const d = document.createElement('div'); d.className = 'msg assistant'; d.id = 'liveMsg';
  d.innerHTML = `<div class="av">${esc(getTheme().avatar || '🦊')}</div><div class="bubble"><div class="who"><b>Kitsu</b><span class="chip fox" id="liveChip">${esc(ev.mode === 'chat' ? 'Kitsu Chat' : 'Kitsu Agente')} · ${esc(ev.model)} · local</span><span class="chip" id="liveState">pensando…</span></div><details class="livethink thinkd" id="liveThinkWrap" hidden ${getTheme().think === 'open' ? 'open' : ''}><summary id="liveThinkSum">💭 Pensando…</summary><div class="thinkbox" id="liveThink"></div></details><div class="md" id="liveText"></div></div>`;
  feed.appendChild(d); feed.scrollTop = feed.scrollHeight;
}
function liveDelta(t) { if (!S.live) return; S.live.text += t; const el = $('#liveText'); if (el) { el.innerHTML = md(S.live.text); const f = $('#feed'); if (f.scrollHeight - f.scrollTop - f.clientHeight < 220) f.scrollTop = f.scrollHeight; } }
function liveThink(t) { if (!S.live) return; S.live.think += t; const el = $('#liveThink'), w = $('#liveThinkWrap'); if (el && w) { w.hidden = false; el.textContent = S.live.think.slice(-1500); el.scrollTop = el.scrollHeight; const n = S.live.think.trim().split(/\s+/).length; $('#liveThinkSum').textContent = `💭 Pensando… (${n} palabras · toca para ${w.open ? 'ocultar' : 'ver'})`; } }
function liveState(t) { const el = $('#liveState'); if (el) el.textContent = t; }

// ---------------- Actividad (inspector) ----------------
const ICON = { system_info: '🖥️', view_image: '👁', screenshot: '📸', disks: '💽', list_dir: '📁', find_files: '🔎', folder_size: '📊', write_file: '📝', copy_path: '📄', move_path: '↪', delete_path: '🗑️', open_item: '🚀', installed_apps: '📦', processes: '⚙️', kill_process: '⛔', run_powershell: '▶',  search_code: '🔍', find_files: '🗂️', list_dir: '📁', read_file: '📖', str_replace: '✏️', write_file: '📝', apply_patch: '🩹', delete_file: '🗑️', run_command: '▶', git_diff: '±', git_status: '⎇', git_branch: '⎇', git_commit: '✔', git_push: '⤴', gh_issues: '🐙', gh_issue_view: '🐙', gh_prs: '🐙', gh_pr_view: '🐙', gh_pr_create: '🐙', web_search: '🌐', fetch_url: '🌐' };
const NAME = { system_info: 'Información del PC', view_image: 'Ver imagen', screenshot: 'Mirar tu pantalla', disks: 'Discos y espacio', folder_size: 'Tamaño de carpeta', copy_path: 'Copiar', move_path: 'Mover', delete_path: 'A la Papelera', open_item: 'Abrir', installed_apps: 'Programas instalados', processes: 'Programas en uso', kill_process: 'Cerrar programa', run_powershell: 'PowerShell',  search_code: 'Buscar en el código', find_files: 'Buscar archivos', list_dir: 'Listar carpeta', read_file: 'Leer', str_replace: 'Editar', write_file: 'Escribir archivo', apply_patch: 'Aplicar parche', delete_file: 'Borrar', run_command: 'Ejecutar', git_diff: 'Ver diff', git_status: 'Estado Git', git_branch: 'Crear rama', git_commit: 'Commit', git_push: 'Push', gh_issues: 'Issues', gh_issue_view: 'Ver issue', gh_prs: 'Pull requests', gh_pr_view: 'Ver PR', gh_pr_create: 'Abrir PR', web_search: 'Buscar en internet', fetch_url: 'Leer página web' };
function argLine(name, a) {
  if (!a) return '';
  if (a.command) return a.command; if (a.target) return a.target; if (a.from) return a.from + ' → ' + (a.to || ''); if (a.filter) return a.filter; if (a.query) return a.query; if (a.pattern) return a.pattern; if (a.url) return a.url;
  if (a.path) return a.path + (a.start_line ? ` :${a.start_line}-${a.end_line || ''}` : '');
  if (a.message) return a.message; if (a.name) return a.name; if (a.number) return '#' + a.number;
  return '';
}
function act(html, cls = '') { const box = $('#activity'); const e = box.querySelector('.empty'); if (e) e.remove(); const d = document.createElement('div'); d.className = 'step ' + cls; d.innerHTML = html; box.appendChild(d); $('#ins-activity').scrollTop = 1e9; return d; }
let curStep = null;
function onEvent(ev) {
  if (ev.projectId && ev.projectId !== S.pid && !['pull', 'pull-done', 'pull-error'].includes(ev.type) && !String(ev.type).startsWith('bench')) return;
  switch (ev.type) {
    case 'run-start': setRunning(true, ev); liveStart(ev); $('#activity').innerHTML = ''; S.changes.clear(); renderChanges(); $('#term').innerHTML = ''; break;
    case 'route': act(`<div class="ic">🧭</div><div class="hd"><b>${esc(ev.label)}</b>${ev.web ? '<span class="muted sm">+ 🌐 web</span>' : ''}</div><div class="arg" title="${esc(ev.why)}">${esc(ev.why)}</div><div class="arg">modelo <b>${esc(ev.model)}</b> · ${esc(ev.modelWhy)}</div>${ev.noVision ? '<div class="note">Para ver imágenes descarga un modelo con visión (p. ej. qwen2.5vl:7b) en Modelos.</div>' : ''}`, 'ok'); liveState(ev.label); break;
    case 'plan': $('#runpillText').textContent = `${ev.client} · ${ev.model} · ${ev.location}`; $('#ctxHint').textContent = `ctx ${ev.numCtx} · ${ev.where}`; act(`<div class="ic">⚙</div><div class="hd"><b>Plan de recursos</b></div><div class="arg">contexto ${ev.numCtx} tokens · ${esc(ev.fit)}</div>${ev.warn ? `<div class="note">${esc(ev.warn)}</div>` : ''}`, 'ok'); break;
    case 'start': act(`<div class="ic">🦊</div><div class="hd"><b>Empiezo</b><span class="muted sm">${ev.mode === 'json' ? 'protocolo JSON' : 'herramientas nativas'}</span></div><div class="arg">${esc(ev.root)}</div>`, 'ok'); break;
    case 'thinking': liveState('pensando…'); break;
    case 'delta': liveDelta(ev.text); break;
    case 'think': liveThink(ev.text); break;
    case 'assistant': if (S.live) { S.live.text = ''; const el = $('#liveText'); if (el && ev.text && !ev.calls.length) el.innerHTML = md(ev.text); else if (el) el.innerHTML = ''; } if (ev.text && ev.calls.length && ev.text.trim().length > 3 && !/^\s*[{`]/.test(ev.text)) act(`<div class="ic">💭</div><div class="livetext">${esc(ev.text.slice(0, 600))}</div>`); break;
    case 'tool': liveState((NAME[ev.name] || ev.name) + '…'); curStep = act(`<div class="ic">${ICON[ev.name] || '•'}</div><div class="hd"><b>${esc(NAME[ev.name] || ev.name)}</b></div><div class="arg" title="${esc(argLine(ev.name, ev.args))}">${esc(argLine(ev.name, ev.args))}</div>`, 'run'); break;
    case 'tool-result': if (curStep) { curStep.className = 'step ' + (ev.ok ? 'ok' : 'err'); const pre = document.createElement('details'); pre.innerHTML = `<summary>${ev.exitCode !== undefined && ev.exitCode !== null ? 'código de salida ' + ev.exitCode : ev.ok ? 'resultado' : 'error'}</summary><pre>${esc(ev.text.slice(0, 3000))}</pre>`; if (!ev.ok || ev.name === 'run_command') pre.open = !ev.ok || ev.exitCode !== 0; curStep.appendChild(pre); curStep = null; } break;
    case 'edit': S.changes.set(ev.file, ev); renderChanges(); break;
    case 'cmd-start': if (!ev.quiet) termWrite(`\n$ ${ev.command}\n`, 'cmd'); break;
    case 'cmd-output': termWrite(ev.data); break;
    case 'cmd-end': if (!ev.quiet) termWrite(`[salida ${ev.exitCode == null ? (ev.cancelled ? 'detenido' : ev.timedOut ? 'tiempo agotado' : '—') : ev.exitCode} · ${fmtMs(ev.ms)}]\n`, ev.exitCode === 0 ? 'code0' : 'codeX'); break;
    case 'web': act(`<div class="ic">🌐</div><div class="hd"><b>${ev.what === 'search' ? 'Búsqueda web' : 'Página web'}</b><span class="muted sm">${ev.what === 'search' ? ev.count + ' resultados' : 'HTTP ' + ev.status}</span></div><div class="arg">${esc(ev.query || ev.url)}</div>`, 'ok'); break;
    case 'stats': liveState(`${(ev.tps || 0).toFixed(1)} tok/s`); break;
    case 'engine-start': liveState(ev.name + ' trabajando…'); curStep = act(`<div class="ic">⚙</div><div class="hd"><b>${esc(ev.name)}</b><span class="muted sm">${esc(ev.model)} · local</span></div><div class="englog" id="engLive"></div>`, 'run'); break;
    case 'engine-line': { const lg = $('#engLive'); if (lg) { const d = document.createElement('div'); if (ev.kind === 'cmd') d.className = 'cmd'; d.textContent = (ev.kind === 'cmd' ? '$ ' : '') + ev.text; lg.appendChild(d); while (lg.childNodes.length > 400) lg.firstChild.remove(); lg.scrollTop = 1e9; } const lt = $('#liveText'); if (lt && ev.kind === 'out') lt.textContent = ev.text.slice(0, 300); break; }
    case 'tl-progress': {
      const pct = ev.total ? Math.round(ev.done / ev.total * 100) : 0;
      const eta = ev.eta > 0 ? (ev.eta >= 3600 ? Math.floor(ev.eta / 3600) + ' h ' + Math.round(ev.eta % 3600 / 60) + ' min' : ev.eta >= 60 ? Math.round(ev.eta / 60) + ' min' : ev.eta + ' s') : '';
      let row = $('#tlProg');
      if (!row) { row = act(`<div class="ic">🌍</div><div class="hd"><b id="tlProgT"></b></div><div class="tlbar"><i id="tlProgB"></i></div><div class="arg" id="tlProgS"></div><div id="tlParts"></div>`, 'run'); row.id = 'tlProg'; }
      $('#tlProgT').textContent = `Traduciendo ${ev.file}`; $('#tlProgB').style.width = pct + '%';
      $('#tlProgS').textContent = `${pct} % · ${ev.label || ''}${eta ? ' · faltan ~' + eta : ''}`;
      liveState(`traduciendo ${pct} %`);
      // Tarjeta grande con porcentaje dentro del mensaje del chat
      let card = $('#tlCard');
      if (!card && $('#liveText')) { $('#liveText').insertAdjacentHTML('beforebegin', `<div class="tlcard" id="tlCard"><div class="tlh"><b id="tlPct">0 %</b><span id="tlFile"></span></div><div class="tlbig"><i id="tlBar"></i></div><div class="tls"><span id="tlLbl"></span><span id="tlEta"></span></div><div class="tlparts" id="tlCardParts"></div></div>`); card = $('#tlCard'); }
      if (card) { $('#tlPct').textContent = pct + ' %'; $('#tlFile').textContent = ev.file; $('#tlBar').style.width = pct + '%'; $('#tlLbl').textContent = ev.label || `${ev.done} de ${ev.total} bloques`; $('#tlEta').textContent = eta ? 'faltan ~' + eta : 'calculando…'; }
      break;
    }
    case 'tl-part': { const html = `<div class="note">📖 Ya están listas las páginas 1-${ev.pages} de ${ev.total}. <button class="ghost sm" data-lopen="${esc(ev.out)}">Abrir lo traducido</button></div>`; const box = $('#tlParts'); if (box) box.innerHTML = html; const cb = $('#tlCardParts'); if (cb) cb.innerHTML = html; break; }
    case 'gh-login': ghModal(ev); break;
    case 'note': act(`<div class="ic">ℹ</div><div class="note">${esc(ev.text)}</div>`); break;
    case 'paused': act(`<div class="ic">🎮</div><div class="note">En pausa: estás jugando. <button class="ghost sm" id="ignGame">Continuar igualmente</button></div>`); liveState('en pausa (gaming)'); break;
    case 'resumed': act(`<div class="ic">▶</div><div class="hd"><b>Continúo</b></div>`); break;
    case 'review-start': act(`<div class="ic">🔎</div><div class="hd"><b>Revisando con ${esc(ev.model)}</b></div>`, 'run'); liveState('revisando…'); break;
    case 'review': act(`<div class="ic">${ev.verdict === 'ok' ? '✅' : '⚠️'}</div><div class="hd"><b>Revisión: ${ev.verdict === 'ok' ? 'correcto' : 'pide cambios'}</b></div><div class="arg">${esc(ev.comment || '')}</div>`, ev.verdict === 'ok' ? 'ok' : 'err'); break;
    case 'error': act(`<div class="ic">✖</div><div class="note">${esc(ev.text)}</div>`, 'err'); break;
    case 'confirm': askConfirm(ev); break;
    case 'run-end': setRunning(false); S.live = null; if (S.pid && ev.threadId) { S.tid = ev.threadId; openThread(ev.threadId); } loadFiles(); break;
    case 'stopping': liveState('deteniendo…'); break;
    case 'thread-updated': if (ev.threadId === S.tid) openThread(ev.threadId); break;
    case 'prefill': $('#input').value = ev.text; setMode('agent'); $('#input').focus(); break;
    case 'pull': onPull(ev); break;
    case 'pull-done': toast('Descargado: ' + ev.name); loadModels(); break;
    case 'pull-error': toast('No se pudo descargar ' + ev.name + ': ' + ev.text, true); loadModels(); break;
    default: if (String(ev.type).startsWith('bench')) onBench(ev);
  }
}
K.on('pj:event', onEvent);
document.addEventListener('click', (e) => { if (e.target.id === 'ignGame') call('ignoreGaming'); });
function termWrite(t, cls) { const term = $('#term'); const span = document.createElement('span'); if (cls) span.className = cls; span.textContent = t; term.appendChild(span); if (term.childNodes.length > 4000) term.removeChild(term.firstChild); $('#ins-terminal').scrollTop = 1e9; }
function renderChanges() {
  $('#chgCount').textContent = S.changes.size ? S.changes.size : '';
  const box = $('#changes');
  if (!S.changes.size) { box.innerHTML = '<div class="empty">Los cambios en tus archivos aparecerán aquí.</div>'; return; }
  box.innerHTML = [...S.changes.values()].map((c) => diffHtml(c.diff, 400)).join('');
}
function setRunning(on, ev) {
  S.running = on;
  $('#sendBtn').hidden = on; $('#stopBtn').hidden = !on; if (!on) { $('#stopBtn').disabled = false; $('#stopBtn').textContent = '■ Detener'; }
  $('#composer').classList.toggle('busy', !!on);
  $('#runpill').classList.toggle('busy', on);
  if (on && ev) $('#runpillText').textContent = `${ev.mode === 'chat' ? 'Kitsu Chat' : 'Kitsu Agente'} · ${ev.model} · local`;
  if (!on) updatePill();
}
function updatePill() { const v = $('#modelSel').value; const m = !v || v === 'auto' ? 'modelo automático' : v; $('#runpillText').textContent = `${S.mode === 'chat' ? 'Kitsu Chat' : S.mode === 'auto' ? 'Kitsu Auto' : 'Kitsu Agente'} · ${m} · local`; }

// ---------------- Confirmaciones ----------------
function askConfirm(ev) {
  const icons = { command: '⚠️', outside: '📂', delete: '🗑️', remote: '🌍', install: '📦' };
  $('#mIcon').textContent = icons[ev.kind] || '⚠️';
  $('#mTitle').textContent = ev.title || 'Confirmar';
  $('#mDetail').textContent = ev.detail || '';
  $('#mReasons').innerHTML = (ev.reasons || []).map((r) => '<li>Va a ' + esc(r) + '</li>').join('');
  $('#modal').hidden = false;
  const done = (ok) => { $('#modal').hidden = true; call('confirmAnswer', { id: ev.id, ok }); $('#mYes').onclick = $('#mNo').onclick = null; };
  $('#mYes').onclick = () => done(true); $('#mNo').onclick = () => done(false);
}
function uiConfirm(title, detail, icon = '⚠️') {
  return new Promise((res) => {
    $('#mIcon').textContent = icon; $('#mTitle').textContent = title; $('#mDetail').textContent = detail; $('#mReasons').innerHTML = ''; $('#modal').hidden = false;
    $('#mYes').onclick = () => { $('#modal').hidden = true; res(true); }; $('#mNo').onclick = () => { $('#modal').hidden = true; res(false); };
  });
}

// ---------------- Composer ----------------
function setMode(m) { S.mode = m; $$('#modeSeg button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m)); $('#revWrap').style.display = m !== 'chat' && ($('#engineSel').value || 'kitsu') === 'kitsu' ? '' : 'none'; $('#engWrap').style.display = m !== 'chat' ? '' : 'none'; $('#webChk') && ($('#webWrap').style.display = m !== 'agent' ? '' : 'none'); $('#input').placeholder = m === 'auto' ? 'Pregunta o pide lo que quieras…' : m === 'agent' ? 'Describe la tarea para tu proyecto…' : 'Escribe, adjunta documentos o pega imágenes…'; updatePill(); updOptSum(); }
$$('#modeSeg button').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
(function addWebToggle() { const l = document.createElement('label'); l.className = 'toggle opt'; l.id = 'webWrap'; l.title = 'Buscar en internet y usar las páginas como fuentes (la IA sigue siendo local)'; l.innerHTML = '<input type="checkbox" id="webChk"><span>🌐 Buscar en internet</span>'; $('#thinkChk').parentElement.after(l); l.style.display = 'none'; })();
// ---- Opciones del compositor: un solo botón con resumen ----
function updOptSum() {
  const parts = [];
  const mv = $('#modelSel') && $('#modelSel').value; parts.push(!mv || mv === 'auto' ? 'Automático' : mv.replace(/:latest$/, '').replace(/-instruct$/, ''));
  if (S.mode !== 'chat' && $('#engineSel') && $('#engineSel').value && $('#engineSel').value !== 'kitsu') parts.push($('#engineSel').selectedOptions[0].textContent.replace(/\s*\(.*\)$/, ''));
  if ($('#thinkChk') && $('#thinkChk').checked) parts.push('💭');
  if ($('#webChk') && $('#webChk').checked && S.mode !== 'agent') parts.push('🌐');
  $('#optSum').textContent = parts.join(' · ');
}
$('#optBtn').addEventListener('click', (e) => { e.stopPropagation(); $('#optPop').hidden = !$('#optPop').hidden; });
document.addEventListener('click', (e) => { if (!e.target.closest('.optwrap')) $('#optPop').hidden = true; });
['modelSel', 'engineSel', 'thinkChk', 'webChk', 'reviewSel'].forEach((id) => { const el = document.getElementById(id); if (el) el.addEventListener('change', updOptSum); });
setTimeout(updOptSum, 800);
function renderAttach() { $('#attachRow').innerHTML = S.attachments.map((f, i) => { const t = THUMBS.get(f); return `<span class="att ${t ? 'img' : ''}" title="${esc(f)}">${t ? `<img src="${esc(t)}" alt="">` : '📎'} <span class="an">${esc(f.split(/[\\/]/).pop())}</span><button data-i="${i}" title="Quitar">✕</button></span>`; }).join(''); }
$('#attachRow').addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (b) { S.attachments.splice(+b.dataset.i, 1); renderAttach(); } });
$('#attachBtn').addEventListener('click', async () => { const fs = await call('pickFiles'); fs.forEach((f) => addAttachment(f)); });
const input = $('#input');
input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(240, input.scrollHeight) + 'px'; });
input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendMsg(); } });
$('#sendBtn').addEventListener('click', sendMsg);
$('#stopBtn').addEventListener('click', () => {
  const b = $('#stopBtn'); b.disabled = true; b.textContent = '■ Deteniendo…';
  call('stop').catch(() => {});
  // Respaldo: si en 8 s no llega el fin de la tarea, la interfaz se libera igual
  setTimeout(() => { if (S.running) { setRunning(false); S.live = null; toast('Tarea detenida'); if (S.tid) openThread(S.tid); } b.disabled = false; b.textContent = '■ Detener'; }, 8000);
});
async function sendMsg() {
  const text = input.value.trim();
  if (!text || S.running) return;
  if (!S.pid) {   // sin proyecto: crea (o reutiliza) "Chat rápido" y sigue, como ChatGPT/Gemini/Claude
    const d = await call('ensureDefault'); S.projects = await call('projects'); await selectProject(d.id);
  }
  const p = cur();
  input.value = ''; input.style.height = 'auto';
  const atts = S.attachments.slice(); S.attachments = []; renderAttach();
  if (!S.thread) S.thread = { messages: [] };
  S.thread.messages = S.thread.messages || [];
  S.thread.messages.push({ role: 'user', content: text, mode: S.mode, attachments: atts.map((a) => ({ name: a.split(/[\\/]/).pop() })) });
  renderFeed();
  try {
    const r = await call('send', { projectId: S.pid, threadId: S.tid, text, mode: S.mode, attachments: atts, model: $('#modelSel').value || 'auto', reviewer: S.mode !== 'chat' ? ($('#reviewSel').value || '') : undefined, think: $('#thinkChk').checked, web: $('#webChk').checked ? true : undefined, engine: $('#engineSel').value || 'kitsu' });
    S.tid = r.threadId; renderThreads();
  } catch (e) { toast(e.message, true); S.thread.messages.pop(); renderFeed(); input.value = text; }
}
// ---------------- Adjuntar: arrastrar y soltar, Ctrl+V y miniaturas ----------------
const THUMBS = new Map();   // ruta → data URL (miniatura)
const isImg = (f) => /\.(png|jpe?g|webp|gif|bmp)$/i.test(f);
async function addAttachment(p, thumb) {
  if (!p || S.attachments.includes(p)) return;
  S.attachments.push(p);
  if (thumb) THUMBS.set(p, thumb);
  else if (isImg(p) && !THUMBS.has(p)) call('thumb', { file: p }).then((t) => { if (t) { THUMBS.set(p, t); renderAttach(); } }).catch(() => {});
  renderAttach();
}
const b64Of = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
// Un File puede ser un archivo real del disco (tiene ruta) o algo en memoria (captura, imagen del navegador)
async function addFileObject(file) {
  const p = K.pathFor(file);
  if (p) return addAttachment(p);
  if (file.size > 60 * 1024 * 1024) { toast('Archivo demasiado grande (máx. 60 MB)', true); return; }
  const b64 = await b64Of(file);
  const ext = (file.type && file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
  const saved = await call('saveTemp', { name: file.name && file.name !== 'image.png' ? file.name : 'imagen.' + ext, b64 });
  addAttachment(saved, file.type.startsWith('image/') ? 'data:' + file.type + ';base64,' + b64 : '');
  toast('📎 ' + (file.type.startsWith('image/') ? 'Imagen pegada' : 'Archivo adjuntado') + ': ' + saved.split(/[\\/]/).pop());
}
async function handleTransfer(dt, fromPaste) {
  let n = 0;
  const files = [...(dt.files || [])];
  for (const f of files) { try { await addFileObject(f); n++; } catch (e) { toast(e.message, true); } }
  if (!n && dt.items) for (const it of dt.items) { if (it.kind === 'file') { const f = it.getAsFile(); if (f) { try { await addFileObject(f); n++; } catch (e) { toast(e.message, true); } } } }
  if (!n && !fromPaste) {
    // Imagen arrastrada desde una página web: llega como enlace
    const html = dt.getData && dt.getData('text/html'); const uri = dt.getData && (dt.getData('text/uri-list') || dt.getData('text/plain'));
    const src = (html && (/<img[^>]+src="([^"]+)"/i.exec(html) || [])[1]) || (uri && /^https?:\/\/\S+$/i.test(uri.trim()) ? uri.trim() : '');
    if (src && /^data:image\//.test(src)) { const saved = await call('saveTemp', { name: 'imagen.png', b64: src.split(',')[1] }); addAttachment(saved, src); n++; }
    else if (src && /^https?:/.test(src)) { try { toast('Descargando la imagen…'); const saved = await call('downloadImage', { url: src }); addAttachment(saved); n++; } catch (e) { toast('No pude traer ese elemento: ' + e.message, true); } }
  }
  return n;
}
// Soltar en CUALQUIER parte de la ventana (y nunca abrir el archivo dentro de Kitsu)
let dragDepth = 0;
const hasPayload = (e) => [...(e.dataTransfer && e.dataTransfer.types || [])].some((t) => /Files|text\/uri-list|text\/html/.test(t));
document.addEventListener('dragenter', (e) => { if (!hasPayload(e)) return; e.preventDefault(); dragDepth++; $('#dropVeil').classList.add('on'); });
document.addEventListener('dragover', (e) => { if (!hasPayload(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
document.addEventListener('dragleave', (e) => { if (!hasPayload(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) $('#dropVeil').classList.remove('on'); });
document.addEventListener('drop', async (e) => {
  e.preventDefault(); dragDepth = 0; $('#dropVeil').classList.remove('on');
  if (!e.dataTransfer) return;
  if ($('.tab[data-tab="work"]') && !$('#pane-work').classList.contains('active')) switchTab('work');
  const n = await handleTransfer(e.dataTransfer, false);
  if (n) input.focus();
});
// Ctrl+V: capturas, imágenes copiadas del navegador y archivos copiados en el Explorador
document.addEventListener('paste', async (e) => {
  const dt = e.clipboardData; if (!dt) return;
  const inField = e.target.closest && e.target.closest('input:not(#input), [contenteditable]');
  if (inField) return;   // otros campos (nombre del proyecto, buscador…): pegado normal
  const hasFile = [...dt.items].some((it) => it.kind === 'file');
  const text = dt.getData('text/plain');
  if (hasFile) { e.preventDefault(); await handleTransfer(dt, true); return; }
  if (!text) {
    // El portapapeles de Windows puede traer archivos del Explorador que el navegador no expone: se los pedimos a Kitsu
    e.preventDefault();
    try { const r = await call('pasteClipboard'); if (r.files && r.files.length) { r.files.forEach((f) => addAttachment(f)); toast(`📎 ${r.files.length} archivo(s) pegado(s)`); } else if (r.image) { const saved = await call('saveTemp', { name: 'imagen.png', b64: r.image }); addAttachment(saved, 'data:image/png;base64,' + r.image); toast('📎 Imagen pegada'); } } catch (er) { toast(er.message, true); }
  }
});
// ---------------- Barra lateral: eventos ----------------
$('#projectList').addEventListener('click', (e) => { const it = e.target.closest('.pitem'); if (it) selectProject(it.dataset.id); });
$('#projFilter').addEventListener('input', renderProjects);
$('#threadList').addEventListener('click', async (e) => {
  const del = e.target.closest('[data-del]');
  if (del) { e.stopPropagation(); if (await uiConfirm('Borrar conversación', 'Se borrará esta conversación de Kitsu.', '🗑️')) { await call('deleteThread', { id: S.pid, threadId: del.dataset.del }); if (S.tid === del.dataset.del) { S.tid = null; S.thread = null; renderFeed(); } renderThreads(); } return; }
  const it = e.target.closest('.titem'); if (it) openThread(it.dataset.id);
});
$('#newThread').addEventListener('click', () => { if (!S.pid) return; S.tid = null; S.thread = null; renderThreads(); renderFeed(); input.focus(); });
$('#newProject').addEventListener('click', () => newProject(true));
async function newProject(withFolder) {
  let folder = '';
  if (withFolder) { folder = await call('pickFolder'); if (!folder) return; }
  const p = await call('createProject', withFolder ? { folder } : { name: 'Proyecto de chat' });
  S.projects = await call('projects'); await selectProject(p.id);
  if (!withFolder) { setMode('chat'); switchTab('settings'); $('#pName').focus(); $('#pName').select(); }
}
$('#feed').addEventListener('click', (e) => {
  const s = e.target.closest('.sugg'); if (s) { input.value = s.dataset.text; input.focus(); input.dispatchEvent(new Event('input')); }
  const fc = e.target.closest('.fcand');
  if (fc) {
    const box = fc.closest('.fpick'); const text = box.dataset.text;
    (async () => {
      try {
        let folder = fc.dataset.folder, repo = fc.dataset.repo;
        if (fc.dataset.pick) { folder = await call('pickFolder'); if (!folder) return; }
        box.querySelectorAll('button').forEach((b) => { b.disabled = true; }); fc.classList.add('busy');
        if (repo) toast('Clonando ' + repo + '…');
        const proj = await call('useFolder', { folder, repo });
        S.projects = await call('projects'); renderProjects();
        await selectProject(proj.id); S.tid = null; S.thread = null;
        setMode('agent'); input.value = text; await sendMsg();
      } catch (err) { toast(err.message, true); box.querySelectorAll('button').forEach((b) => { b.disabled = false; }); fc.classList.remove('busy'); }
    })();
    return;
  }
  if (e.target.id === 'heroNew') newProject(true);
  if (e.target.id === 'heroChat') newProject(false);
});

// ---------------- Pestañas ----------------
function switchTab(t) { $$('#mainTabs .tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === t)); $$('.pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + t)); if (t === 'models') { loadModels(true); loadEngines(); } if (t === 'github') loadGithub(); if (t === 'settings') loadSettingsPane(); }
$$('#mainTabs .tab').forEach((b) => b.addEventListener('click', () => switchTab(b.dataset.tab)));
$$('#insTabs .tab').forEach((b) => b.addEventListener('click', () => { $$('#insTabs .tab').forEach((x) => x.classList.toggle('active', x === b)); $$('.ins').forEach((p) => p.classList.toggle('active', p.id === 'ins-' + b.dataset.ins)); }));
$$('.wbtn').forEach((b) => b.addEventListener('click', () => K.send(b.dataset.w === 'close' ? 'pj:close' : b.dataset.w === 'min' ? 'pj:minimize' : 'pj:maximize')));

// ---------------- Modelos y rendimiento ----------------
async function loadHw(force) {
  try { S.hw = await call('hardware', { force }); } catch (e) { return; }
  const h = S.hw;
  const g = (h.gpus || []).filter((x) => x.name);
  $('#hwBody').innerHTML = `
    <div class="hwrow"><span class="k">CPU</span><span class="v"><b>${esc(h.cpu.name)}</b> · ${h.cpu.cores || '?'} núcleos / ${h.cpu.threads} hilos</span></div>
    <div class="hwrow"><span class="k">RAM</span><span class="v"><b>${fmtB(h.ram.total)}</b> · ${fmtB(h.ram.free)} libres<div class="bar"><i style="width:${Math.round((1 - h.ram.free / h.ram.total) * 100)}%"></i></div></span></div>
    ${g.map((x) => `<div class="hwrow"><span class="k">GPU</span><span class="v"><b>${esc(x.name)}</b><br>VRAM dedicada: <b>${fmtB(x.vramTotal)}</b>${x.vramFree != null && x.measured && x.vramUsed != null ? ` (${fmtB(x.vramFree)} libres, medido)` : ''} · compartida: hasta ${fmtB(x.sharedMax)} de la RAM <span class="muted sm">(mucho más lenta)</span><br><span class="muted sm">Fuente: ${esc(x.source || '')}</span></span></div>`).join('') || '<div class="hwrow"><span class="k">GPU</span><span class="v">Sin GPU dedicada detectada: los modelos irán por CPU.</span></div>'}
    <div class="hwrow"><span class="k">Disco</span><span class="v"><b>${fmtB(h.disk.free)}</b> libres donde Ollama guarda los modelos <span class="muted sm">(${esc(h.disk.path)})</span></span></div>`;
  renderHwMini(); pollLive();
}
$('#hwRefresh').addEventListener('click', () => loadHw(true).then(() => loadModels()));
const capChips = (m) => [m.tools ? '<span class="chip ok">🛠 herramientas</span>' : '<span class="chip warn">JSON</span>', m.vision ? '<span class="chip">👁 visión</span>' : '', m.thinking ? '<span class="chip">🧠 razona</span>' : ''].join('');
const fitHtml = (f) => (f ? `<span class="fit ${f.where}">● ${esc(f.label)}</span>` : '');
async function loadModels(withHw) {
  if (withHw && !S.hw) await loadHw();
  let m; try { m = await call('models'); } catch (e) { toast(e.message, true); return; }
  S.models = m;
  $('#ollamaState').className = 'ollama ' + (m.up ? 'on' : 'off');
  $('#ollamaVer').textContent = m.up ? 'Ollama ' + (m.version || '') + ' · 127.0.0.1:11434' : 'Ollama no responde';
  fillSelects();
  const checks = m.checks || {};
  $('#installedGrid').innerHTML = m.installed.map((x) => {
    const c = checks[x.name];
    const sel = x.name === ($('#modelSel').value || S.settings.projModel);
    return `<div class="mcard ${sel ? 'sel' : ''}"><div class="nm">${esc(x.name)}</div><div class="muted sm">${fmtB(x.size)} · ${esc(x.params)} ${esc(x.quant)} · ctx ${x.ctx ? Math.round(x.ctx / 1024) + 'K' : '?'}</div><div class="caps">${capChips(x)}</div>${fitHtml(x.fit)}
      <div class="sm ${c ? (c.ok ? 'okc' : 'badc') : 'muted'}">${c ? esc(c.detail) + ' · ' + fmtMs(c.ms) : 'Herramientas sin verificar'}</div>
      <div class="row"><button class="ghost sm" data-check="${esc(x.name)}">Verificar herramientas</button><button class="ghost sm" data-use="${esc(x.name)}">Usar</button><button class="ghost sm" data-rev="${esc(x.name)}">Revisor</button><button class="ghost sm" data-rm="${esc(x.name)}" title="Borrar de Ollama">🗑</button></div></div>`;
  }).join('') || `<div class="empty">${m.up ? 'No hay modelos instalados. Descarga uno de los candidatos.' : 'Ollama no está abierto. Kitsu intenta encenderlo; si no lo tienes, instálalo desde ollama.com.'}</div>`;
  $('#candGrid').innerHTML = m.candidates.map((c) => `<div class="mcard"><div class="nm">${esc(c.exactName)}</div><div class="muted sm">${esc(c.role)} · ${esc(c.use)}</div><div class="caps">${c.tools ? '<span class="chip ok">🛠 herramientas</span>' : '<span class="chip warn">JSON</span>'}${c.vision ? '<span class="chip">👁 visión</span>' : ''}</div>${fitHtml(c.fit)}
    <div class="row">${c.installed ? `<span class="chip ok">Instalado · ${fmtB(c.realSize)}</span>` : `<button class="primary sm" data-pull="${esc(c.name)}" data-size="${c.size}">Descargar ≈ ${fmtB(c.size)}</button>`}</div><div class="progress" id="pg-${esc(c.name.replace(/[^\w]/g, '_'))}" hidden><i></i></div></div>`).join('');
  renderBench(m.bench);
  renderClaudeCode();
}
function fillSelects() {
  const m = S.models; if (!m) return;
  const cur_ = $('#modelSel').value || (cur() && cur().model) || S.settings.projModel;
  const rev = $('#reviewSel').value || S.settings.projReviewer;
  const opts = m.installed.map((x) => `<option value="${esc(x.name)}">${esc(x.name)} · ${fmtB(x.size)}</option>`).join('');
  $('#modelSel').innerHTML = '<option value="auto">✨ Automático (el mejor para cada tarea)</option>' + opts;
  $('#modelSel').value = cur_ && m.installed.some((x) => x.name === cur_) ? cur_ : 'auto';
  $('#reviewSel').innerHTML = '<option value="">Sin revisor</option>' + opts;
  $('#reviewSel').value = m.installed.some((x) => x.name === rev) ? rev : '';
  updatePill();
}
$('#modelSel').addEventListener('change', () => { call('setSettings', { projModel: $('#modelSel').value === 'auto' ? '' : $('#modelSel').value }).then((s) => (S.settings = s)); updatePill(); });
$('#reviewSel').addEventListener('change', () => call('setSettings', { projReviewer: $('#reviewSel').value }).then((s) => (S.settings = s)));
$('#thinkChk').addEventListener('change', () => call('setSettings', { projThink: $('#thinkChk').checked }));
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.check) { b.disabled = true; b.textContent = 'Probando…'; try { const r = await call('toolCheck', { name: b.dataset.check }); toast(b.dataset.check + ': ' + r.detail, !r.ok); } catch (er) { toast(er.message, true); } loadModels(); }
  if (b.dataset.use) { $('#modelSel').value = b.dataset.use; S.settings = await call('setSettings', { projModel: b.dataset.use }); toast('Modelo principal: ' + b.dataset.use); loadModels(); }
  if (b.dataset.rev) { $('#reviewSel').value = b.dataset.rev; S.settings = await call('setSettings', { projReviewer: b.dataset.rev }); toast('Revisor: ' + b.dataset.rev); }
  if (b.dataset.rm) { try { await call('removeModel', { name: b.dataset.rm }); } catch (er) { toast(er.message, true); } loadModels(); }
  if (b.dataset.pull) {
    const ok = await uiConfirm('Descargar ' + b.dataset.pull, `Tamaño aproximado: ${fmtB(+b.dataset.size)}. Se descarga desde la biblioteca de Ollama y se guarda en tu disco (${S.hw ? fmtB(S.hw.disk.free) + ' libres' : ''}).`, '⬇️');
    if (!ok) return; b.disabled = true; b.textContent = 'Descargando…'; await call('pull', { name: b.dataset.pull });
  }
});
function onPull(ev) { const pg = document.getElementById('pg-' + ev.name.replace(/[^\w]/g, '_')); if (pg) { pg.hidden = false; pg.firstElementChild.style.width = (ev.total ? Math.round(ev.completed / ev.total * 100) : 2) + '%'; pg.title = ev.status; } }

// Banco de pruebas
$('#benchBtn').addEventListener('click', async () => {
  const names = S.models ? S.models.installed.map((x) => x.name) : [];
  const ok = await uiConfirm('Probar modelos en este PC', `Probaré ${names.length} modelo(s) instalados con la misma tarea en copias de un proyecto temporal: ${names.join(', ')}.\nPuede tardar varios minutos por modelo; cada modelo se descarga de la memoria al terminar.`, '🏁');
  if (!ok) return;
  try { await call('bench', { names }); $('#benchBtn').disabled = true; $('#benchStop').hidden = false; $('#benchLive').innerHTML = ''; $('#benchState').textContent = 'en marcha…'; } catch (e) { toast(e.message, true); }
});
$('#benchStop').addEventListener('click', () => call('stop'));
function benchLog(t) { const d = document.createElement('div'); d.textContent = t; $('#benchLive').appendChild(d); $('#benchLive').scrollTop = 1e9; }
function onBench(ev) {
  if (ev.type === 'bench-hw') benchLog('PC: ' + ev.info.summary);
  if (ev.type === 'bench-check') benchLog('Verificando herramientas de ' + ev.model + '…');
  if (ev.type === 'bench-start') { benchLog('▶ ' + ev.model + ' · ' + ev.fit.label); $('#benchState').textContent = 'probando ' + ev.model; }
  if (ev.type === 'bench-event' && ev.ev && ev.ev.type === 'tool') benchLog('   ' + ev.model + ' → ' + (NAME[ev.ev.name] || ev.ev.name) + ' ' + argLine(ev.ev.name, ev.ev.args).slice(0, 60));
  if (ev.type === 'bench-result') { const r = ev.result; benchLog(r.skipped ? '⏭ ' + r.model + ': ' + r.reason : (r.solved ? '✅ ' : '❌ ') + r.model + ' · ' + fmtMs(r.ms) + ' · ' + r.tps + ' tok/s'); }
  if (ev.type === 'bench-done') { $('#benchBtn').disabled = false; $('#benchStop').hidden = true; $('#benchState').textContent = ev.data.recommended ? 'Recomendado: ' + ev.data.recommended : 'Ningún modelo resolvió la tarea'; renderBench(ev.data); loadModels(); }
  if (ev.type === 'bench-error') { $('#benchBtn').disabled = false; $('#benchStop').hidden = true; toast(ev.text, true); }
}
function renderBench(b) {
  if (!b || !b.results) { $('#benchCard').hidden = true; return; }
  $('#benchCard').hidden = false;
  $('#benchWhen').textContent = new Date(b.when).toLocaleString() + ' · ' + (b.hardware || '');
  $('#benchTable').innerHTML = `<table class="bt"><tr><th>Modelo</th><th>¿Resolvió?</th><th>Herramientas</th><th>Prueba</th><th>Tiempo</th><th>tok/s</th><th>Pasos</th><th></th></tr>` +
    b.results.map((r) => r.skipped ? `<tr><td>${esc(r.model)}</td><td colspan="7" class="muted">${esc(r.reason)}</td></tr>` :
      `<tr class="${r.model === b.recommended ? 'best' : ''}"><td><b>${esc(r.model)}</b>${r.model === b.recommended ? ' <span class="chip fox">⭐ recomendado</span>' : ''}<div class="muted sm">${esc(r.mode === 'json' ? 'protocolo JSON' : 'nativo')} · ctx ${r.numCtx} · ${esc(r.where)}</div></td><td>${r.solved ? '<span class="chip ok">Sí</span>' : '<span class="chip bad">No</span>'}${!r.testsUnchanged ? ' <span class="chip bad">tocó las pruebas</span>' : ''}</td><td class="num">${r.toolsOk ? '✔' : '✖'} ${r.toolScore}%<div class="muted sm">${r.toolCalls} llamadas · ${r.invalidCalls} inválidas</div></td><td class="num">${r.exitCode === 0 ? '<span class="okc">salida 0</span>' : '<span class="badc">salida ' + r.exitCode + '</span>'}${r.verifiedByModel ? '' : '<div class="muted sm">el modelo no verificó</div>'}</td><td class="num">${fmtMs(r.ms)}</td><td class="num">${r.tps}</td><td class="num">${r.steps}</td><td><button class="ghost sm" data-use="${esc(r.model)}">Usar</button></td></tr>`).join('') + '</table>';
}
function renderClaudeCode() {
  const inst = S.claude && S.claude.installed;
  const opts = (S.models ? S.models.installed : []).filter((x) => x.tools).map((x) => `<option>${esc(x.name)}</option>`).join('');
  $('#ccRow').innerHTML = inst
    ? `<select id="ccModel">${opts || '<option value="">(sin modelos con herramientas)</option>'}</select><button class="primary" id="ccOpen">Abrir Claude Code aquí</button><span class="muted sm" id="ccLabel"></span>`
    : `<span class="chip warn">Claude Code no está instalado</span><button class="ghost" id="ccInstall">Instalarlo (npm)</button><span class="muted sm">Opcional: Kitsu Agente no lo necesita.</span>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.id === 'ccOpen') { try { const r = await call('claudeCode', { id: S.pid, model: $('#ccModel').value }); $('#ccLabel').textContent = '▶ ' + r.label; toast('Abierto: ' + r.label); } catch (er) { toast(er.message, true); } }
  if (e.target.id === 'ccInstall') { call('installTool', { which: 'claude' }); }
});

// ---------------- Git y GitHub ----------------
async function loadAccount() {
  const box = $('#ghAccount'); if (!box) return;
  box.innerHTML = '<div class="muted">Comprobando tu cuenta…</div>';
  let a; try { a = await call('ghAccount'); } catch (e) { box.innerHTML = esc(e.message); return; }
  if (!a.gh) { box.innerHTML = `<div class="ghacc"><span class="chip warn">GitHub CLI no está instalado</span><button class="primary" data-install="gh">Instalar GitHub CLI</button>${a.git ? '' : '<button class="ghost" data-install="git">Instalar Git</button>'}</div>`; $('#ghRepos').innerHTML = ''; return; }
  if (!a.auth) { box.innerHTML = `<div class="ghacc"><span class="chip warn">Sin conectar</span><span class="muted">Inicia sesión una vez y Kitsu podrá ver tus repos, issues y PR, clonar, hacer commits y push (siempre con tu permiso para publicar).</span><button class="primary" id="ghLoginBtn">Conectar con GitHub</button></div>`; $('#ghRepos').innerHTML = ''; return; }
  const u = a.user;
  box.innerHTML = `<div class="ghacc"><img src="${esc(u.avatar)}" alt=""><div><b>${esc(u.name || u.login)}</b><div class="muted sm">@${esc(u.login)} · ${u.repos || 0} repositorios</div></div><span class="chip ok">Conectado</span><div class="grow"></div><input id="repoFilter" placeholder="Buscar repositorio…" style="max-width:220px"><button class="ghost sm" id="ghReload">Actualizar</button></div>`;
  loadRepos();
}
async function loadRepos() {
  const el = $('#ghRepos'); el.innerHTML = '<div class="muted">Cargando repositorios…</div>';
  try {
    const list = await call('ghRepos', { query: ($('#repoFilter') || {}).value || '' });
    el.innerHTML = list.map((r) => `<div class="repo"><div class="rn">${esc(r.nameWithOwner)} <span class="chip">${r.visibility === 'PRIVATE' ? '🔒 privado' : '🌍 público'}</span>${r.language ? `<span class="chip">${esc(r.language)}</span>` : ''}</div><div class="rd">${esc(r.description || 'Sin descripción')} · ${new Date(r.updatedAt).toLocaleDateString()}</div><div class="ra">${r.project ? `<button class="ghost sm" data-openproj="${r.project}">Abrir</button>` : `<button class="primary sm" data-clone="${esc(r.nameWithOwner)}">Clonar y abrir</button>`}</div></div>`).join('') || '<div class="empty">Sin repositorios.</div>';
  } catch (e) { el.innerHTML = `<div class="muted">${esc(e.message)}</div>`; }
}
document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.id === 'ghLoginBtn') { ghModal({ state: 'start' }); await call('ghLogin').catch((er) => ghModal({ state: 'error', text: er.message })); }
  if (t.id === 'ghReload') loadAccount();
  if (t.dataset && t.dataset.openproj) { switchTab('work'); selectProject(t.dataset.openproj); }
  if (t.dataset && t.dataset.clone) { t.disabled = true; t.textContent = 'Clonando…'; try { const p = await call('ghClone', { repo: t.dataset.clone }); S.projects = await call('projects'); await selectProject(p.id); toast('Clonado en ' + p.folder); loadRepos(); loadGithub(); } catch (er) { toast(er.message, true); t.disabled = false; t.textContent = 'Clonar y abrir'; } }
  if (t.id === 'ghCreateRepo') { try { const r = await call('ghCreateRepo', { id: S.pid, isPrivate: true }); if (r) { toast('Repositorio creado en GitHub'); loadGithub(); loadRepos(); } } catch (er) { toast(er.message, true); } }
});
document.addEventListener('input', (e) => { if (e.target.id === 'repoFilter') { clearTimeout(loadRepos.t); loadRepos.t = setTimeout(loadRepos, 300); } });
// ---- Conectar con GitHub: el código de un solo uso, visible y copiado ----
function ghModal(ev) {
  let m = $('#ghModal');
  if (!m) { m = document.createElement('div'); m.id = 'ghModal'; m.className = 'ghm-veil'; document.body.appendChild(m); }
  m.hidden = false;
  const close = '<button class="ghost" data-ghm="close">Cerrar</button>';
  if (ev.state === 'start') m.innerHTML = `<div class="ghm"><div class="ghm-ic">🐙</div><h3>Conectando con GitHub…</h3><p class="muted">Pidiendo un código de un solo uso a GitHub.</p><div class="spin"></div></div>`;
  if (ev.state === 'code') m.innerHTML = `<div class="ghm"><div class="ghm-ic">🐙</div><h3>Escribe este código en GitHub</h3>
    <div class="ghcode">${ev.code.split('').map((c) => c === '-' ? '<i>-</i>' : `<b>${esc(c)}</b>`).join('')}</div>
    <p class="muted">Ya está <b>copiado</b>: en la página de GitHub pulsa en la primera casilla y pega con <kbd>Ctrl</kbd>+<kbd>V</kbd>, luego <b>Continue</b> y <b>Authorize</b>.</p>
    <div class="row" style="justify-content:center"><button class="primary" data-ghm="open" data-url="${esc(ev.url)}">Abrir github.com/login/device</button><button class="ghost" data-ghm="copy" data-code="${esc(ev.code)}">📋 Copiar otra vez</button></div>
    <div class="ghwait"><div class="spin sm"></div> Esperando a que autorices en GitHub… Kitsu lo detecta solo.</div>
    <div class="row" style="justify-content:center"><button class="ghost sm" data-ghm="cancel">Cancelar</button></div></div>`;
  if (ev.state === 'done') { m.innerHTML = `<div class="ghm"><div class="ghm-ic ok">✔</div><h3>GitHub conectado${ev.user ? ' como ' + esc(ev.user) : ''}</h3><p class="muted">Kitsu ya puede ver tus repos, issues y PR, clonar, hacer commits y push (publicar siempre te pide confirmación). El token lo guarda GitHub CLI de forma segura y nunca llega al modelo.</p><div class="row" style="justify-content:center">${close}</div></div>`; loadAccount(); loadGithub(); }
  if (ev.state === 'error') m.innerHTML = `<div class="ghm"><div class="ghm-ic bad">!</div><h3>No se completó</h3><p class="muted">${esc(ev.text || '')}</p><div class="row" style="justify-content:center"><button class="primary" id="ghLoginBtn">Intentar de nuevo</button>${close}</div></div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-ghm]'); if (!b) { if (e.target.id === 'ghModal') $('#ghModal').hidden = true; return; }
  const a = b.dataset.ghm;
  if (a === 'open') call('openExternal', { url: b.dataset.url });
  if (a === 'copy') { navigator.clipboard.writeText(b.dataset.code).then(() => toast('📋 Código copiado')).catch(() => {}); }
  if (a === 'cancel') { call('ghLoginCancel').catch(() => {}); $('#ghModal').hidden = true; }
  if (a === 'close') $('#ghModal').hidden = true;
});
function waitLogin() { let n = 0; const iv = setInterval(async () => { n++; const a = await call('ghAccount').catch(() => null); if ((a && a.auth) || n > 60) { clearInterval(iv); loadAccount(); loadGithub(); if (a && a.auth) toast('✔ GitHub conectado'); } }, 4000); }

async function loadGithub() {
  loadAccount();
  const p = cur();
  if (!p || !p.folder) { $('#ghStatus').innerHTML = '<div class="empty">Este proyecto no tiene carpeta. Clona uno de tus repositorios de arriba o elige una carpeta en Ajustes.</div>'; $('#ghIssues').innerHTML = $('#ghPrs').innerHTML = ''; return; }
  $('#ghStatus').innerHTML = '<div class="muted">Comprobando…</div>';
  let st; try { st = await call('github', { id: p.id, what: 'status' }); } catch (e) { $('#ghStatus').innerHTML = esc(e.message); return; }
  $('#ghStatus').innerHTML = `<div class="row">
    ${st.git ? '<span class="chip ok">Git instalado</span>' : '<span class="chip bad">Git no instalado</span> <button class="ghost sm" data-install="git">Instalar Git</button>'}
    ${st.gh ? (st.auth ? `<span class="chip ok">GitHub conectado${st.user ? ' · ' + esc(st.user) : ''}</span>` : '<span class="chip warn">GitHub CLI sin sesión</span> <button class="ghost sm" id="ghLogin">Iniciar sesión</button>') : '<span class="chip warn">GitHub CLI no instalado</span> <button class="ghost sm" data-install="gh">Instalar gh</button>'}
    ${st.repo ? `<span class="chip">⎇ ${esc(st.branch)}</span><span class="chip">${esc(st.remote || 'sin remoto')}</span>` : '<span class="chip">No es un repositorio Git</span>'}${st.gh && st.auth && !st.remote ? '<button class="primary sm" id="ghCreateRepo">Subir este proyecto a GitHub (repo privado)</button>' : ''}
  </div>${st.changes ? `<pre class="out">${esc(st.changes)}</pre>` : st.repo ? '<p class="muted sm">Sin cambios pendientes.</p>' : ''}<p class="muted sm">El trabajo local funciona aunque GitHub esté desconectado. Tus credenciales se quedan en la sesión de gh/Git: nunca se envían al modelo.</p>`;
  if (st.gh && st.auth && st.repo) {
    const [is, prs] = await Promise.all([call('github', { id: p.id, what: 'issues' }).catch((e) => ({ error: e.message })), call('github', { id: p.id, what: 'prs' }).catch((e) => ({ error: e.message }))]);
    $('#ghIssues').innerHTML = Array.isArray(is) ? (is.map((i) => `<div class="li"><span class="chip">#${i.number}</span><span class="t" title="${esc(i.title)}">${esc(i.title)}</span><button class="ghost sm" data-issue="${i.number}">Resolver con el agente</button></div>`).join('') || '<div class="empty">Sin issues abiertos 🎉</div>') : `<div class="muted sm">${esc(is.error)}</div>`;
    $('#ghPrs').innerHTML = Array.isArray(prs) ? (prs.map((r) => `<div class="li"><span class="chip">#${r.number}</span><span class="t">${esc(r.title)}</span><span class="chip">${esc(r.headRefName)}</span></div>`).join('') || '<div class="empty">Sin pull requests abiertos</div>') : `<div class="muted sm">${esc(prs.error)}</div>`;
  } else { $('#ghIssues').innerHTML = $('#ghPrs').innerHTML = '<div class="empty">Conecta GitHub CLI para ver issues y PR.</div>'; }
}
$('#ghRefresh').addEventListener('click', loadGithub);
document.addEventListener('click', async (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.install) { await call('installTool', { which: t.dataset.install }).catch((er) => toast(er.message, true)); }
  if (t.id === 'ghLogin') { ghModal({ state: 'start' }); call('ghLogin').catch((er) => ghModal({ state: 'error', text: er.message })); }
  if (t.dataset && t.dataset.issue) {
    const iss = await call('github', { id: S.pid, what: 'issue', arg: t.dataset.issue }).catch(() => null);
    switchTab('work'); setMode('agent');
    input.value = `Resuelve el issue #${t.dataset.issue}${iss && iss.title ? ' «' + iss.title + '»' : ''}. Crea una rama nueva, haz el cambio, ejecuta las pruebas y haz commit (no hagas push).` + (iss && iss.body ? '\n\nDescripción del issue:\n' + iss.body.slice(0, 3000) : '');
    input.focus(); input.dispatchEvent(new Event('input'));
  }
});
async function ghAct(what, arg) { const out = $('#ghOut'); out.hidden = false; out.textContent = 'Ejecutando…'; try { const r = await call('github', { id: S.pid, what, arg }); out.textContent = typeof r === 'string' ? r : (r.text || JSON.stringify(r, null, 1)); } catch (e) { out.textContent = e.message; } loadGithub(); }
$('#branchBtn').addEventListener('click', () => ghAct('branch', $('#branchName').value.trim()));
$('#commitBtn').addEventListener('click', () => ghAct('commit', $('#commitMsg').value.trim()));
$('#pushBtn').addEventListener('click', () => ghAct('push'));
$('#prBtn').addEventListener('click', () => ghAct('pr', { title: $('#prTitle').value.trim() }));

// ---------------- Ajustes del proyecto ----------------
async function pickFolderFor(p) { const f = await call('pickFolder'); if (!f) return; await call('updateProject', { id: p.id, patch: { folder: f } }); S.projects = await call('projects'); renderProjects(); loadSettingsPane(); loadFiles(); $('#crumb').textContent = f; }
function loadSettingsPane() {
  const p = cur(); if (!p) return;
  $('#pName').value = p.name; $('#pFolder').value = p.folder || ''; $('#pInstr').value = p.instructions || '';
  S.chosenColor = p.color;
  $('#pColors').innerHTML = COLORS.map((c) => `<i style="background:${c}" class="${c === p.color ? 'on' : ''}" data-c="${c}"></i>`).join('');
  $('#sSteps').value = S.settings.projMaxSteps || 40; $('#sCtx').value = String(S.settings.projCtx || 'auto'); $('#sAlt').value = S.settings.projAlternate || 'auto'; $('#sWeb').value = S.settings.projWeb === false ? '0' : '1';
  loadKnowledge(); renderAutos();
}
$('#pColors').addEventListener('click', (e) => { const c = e.target.dataset.c; if (!c) return; S.chosenColor = c; $$('#pColors i').forEach((i) => i.classList.toggle('on', i.dataset.c === c)); });
$('#pPick').addEventListener('click', () => pickFolderFor(cur()));
$('#pOpen').addEventListener('click', () => call('openFolder', { id: S.pid }));
$('#pSave').addEventListener('click', async () => { await call('updateProject', { id: S.pid, patch: { name: $('#pName').value.trim() || 'Proyecto', instructions: $('#pInstr').value, color: S.chosenColor } }); S.projects = await call('projects'); renderProjects(); toast('Proyecto guardado'); });
$('#pDelete').addEventListener('click', async () => { const p = cur(); if (!(await uiConfirm('Quitar «' + p.name + '» de Kitsu', 'Se borran sus conversaciones y conocimiento en Kitsu. Tu carpeta de código NO se toca.', '🗑️'))) return; await call('deleteProject', { id: p.id }); S.projects = await call('projects'); S.pid = null; if (S.projects[0]) selectProject(S.projects[0].id); else { renderProjects(); renderThreads(); renderFeed(); } });
['sSteps', 'sCtx', 'sAlt', 'sWeb'].forEach((id) => $('#' + id).addEventListener('change', async () => { S.settings = await call('setSettings', { projMaxSteps: +$('#sSteps').value || 40, projCtx: $('#sCtx').value, projAlternate: $('#sAlt').value, projWeb: $('#sWeb').value === '1' }); toast('Ajustes guardados'); }));
async function loadKnowledge() {
  const ks = await call('knowledge', { id: S.pid });
  $('#kList').innerHTML = ks.map((k) => `<div class="li"><span>${k.kind === 'imagen' ? '🖼️' : k.kind === 'pdf' ? '📕' : k.kind === 'office' ? '📄' : '📃'}</span><span class="t">${esc(k.name)}</span><span class="muted sm">${k.error ? '<span class="badc">' + esc(k.error) + '</span>' : (k.chars ? k.chars.toLocaleString() + ' caracteres' : fmtB(k.bytes))}</span><button class="ghost sm" data-k="${k.id}">Quitar</button></div>`).join('') || '<div class="empty">Sin archivos todavía. Añádelos o arrástralos.</div>';
}
$('#kAdd').addEventListener('click', async () => { const fs = await call('pickFiles'); if (!fs.length) return; toast('Leyendo ' + fs.length + ' archivo(s)…'); const r = await call('addKnowledge', { id: S.pid, paths: fs }); const bad = r.filter((x) => x.error); toast(bad.length ? bad.length + ' archivo(s) sin texto legible' : 'Añadidos ' + r.length + ' archivo(s)', bad.length > 0); loadKnowledge(); });
$('#kList').addEventListener('click', async (e) => { const k = e.target.dataset.k; if (k) { await call('removeKnowledge', { id: S.pid, kid: k }); loadKnowledge(); } });
const DAYS = ['D', 'L', 'M', 'X', 'J', 'V', 'S'];
function renderAutos() {
  const p = cur(); const list = p.automations || [];
  $('#autoList').innerHTML = list.map((a, i) => `<div class="li" data-ai="${i}"><input type="checkbox" class="aOn" ${a.enabled ? 'checked' : ''} title="Activa"><input class="aName" value="${esc(a.name)}" style="max-width:150px"><input class="aTime" type="time" value="${esc(a.time)}" style="max-width:110px"><span class="row">${DAYS.map((d, j) => `<label class="toggle"><input type="checkbox" class="aDay" data-d="${j}" ${(a.days || []).includes(j) ? 'checked' : ''}>${d}</label>`).join('')}</span><select class="aMode"><option value="agent" ${a.mode !== 'chat' ? 'selected' : ''}>🤖</option><option value="chat" ${a.mode === 'chat' ? 'selected' : ''}>💬</option></select><input class="aPrompt" value="${esc(a.prompt)}" placeholder="¿Qué debe hacer?"><button class="ghost sm aDel">✕</button></div>`).join('') || '<div class="empty">Sin automatizaciones.</div>';
}
$('#autoAdd').addEventListener('click', async () => { const p = cur(); const list = (p.automations || []).concat([{ id: Date.now().toString(36), name: 'Revisión diaria', time: '09:00', days: [1, 2, 3, 4, 5], mode: 'agent', prompt: 'Ejecuta las pruebas del proyecto y dime si algo falla (no cambies nada).', enabled: true }]); await saveAutos(list); });
$('#autoList').addEventListener('change', () => { const list = $$('#autoList .li').map((row) => ({ id: (cur().automations[+row.dataset.ai] || {}).id, enabled: row.querySelector('.aOn').checked, name: row.querySelector('.aName').value, time: row.querySelector('.aTime').value, days: $$('.aDay', row).filter((x) => x.checked).map((x) => +x.dataset.d), mode: row.querySelector('.aMode').value, prompt: row.querySelector('.aPrompt').value })); saveAutos(list, true); });
$('#autoList').addEventListener('click', (e) => { if (e.target.classList.contains('aDel')) { const i = +e.target.closest('.li').dataset.ai; const list = cur().automations.slice(); list.splice(i, 1); saveAutos(list); } });
async function saveAutos(list, quiet) { await call('updateProject', { id: S.pid, patch: { automations: list } }); S.projects = await call('projects'); if (!quiet) renderAutos(); }

// ---------------- Archivos ----------------
async function loadFiles() {
  const p = cur();
  if (!p || !p.folder) { $('#fileHead').textContent = ''; $('#tree').textContent = 'Sin carpeta.'; return; }
  try { const pr = await call('profile', { id: p.id }); $('#fileHead').innerHTML = `${esc(pr.kinds.join(', ') || 'Proyecto')} · ${pr.files} archivos${pr.git ? ' · ⎇ ' + esc(pr.branch) : ''}${pr.testCmd ? ' · pruebas: <code>' + esc(pr.testCmd) + '</code>' : ''}`; $('#tree').textContent = pr.tree; }
  catch (e) { $('#tree').textContent = e.message; }
}

// ---------------- Inicio ----------------
// ---------------- Tema, personalización e idioma ----------------
const THEME_KEY = 'kitsu:theme';
const DEF = { theme: 'dark', accent: 'fox', custom: '', size: 'm', font: 'segoe', density: 'cozy', corners: 'round', bg: 'glow', think: 'fold', bubbles: 'card', width: 'normal', avatar: '🦊', motion: 'on' };
function getTheme() { try { return { ...DEF, ...(JSON.parse(localStorage.getItem(THEME_KEY)) || {}) }; } catch (e) { return { ...DEF }; } }
const hex2rgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
function applyTheme(t) {
  const r = document.documentElement;
  const sysDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  r.dataset.theme = t.theme === 'auto' ? (sysDark ? 'dark' : 'light') : (t.theme || 'dark');
  r.dataset.accent = t.custom ? 'custom' : (t.accent || 'fox');
  for (const k of ['size', 'font', 'density', 'corners', 'bg', 'think', 'bubbles', 'width', 'motion']) r.dataset[k] = t[k];
  const rgb = t.custom && hex2rgb(t.custom);
  if (rgb) { const lum = (0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2]) / 255; const light = rgb.map((v) => Math.round(v + (255 - v) * 0.35)); r.style.setProperty('--fox', t.custom); r.style.setProperty('--fox2', `rgb(${light})`); r.style.setProperty('--foxglow', `rgba(${rgb},.16)`); r.style.setProperty('--foxline', `rgba(${rgb},.5)`); r.style.setProperty('--on-accent', lum > 0.6 ? '#111' : '#fff'); }
  else ['--fox', '--fox2', '--foxglow', '--foxline', '--on-accent'].forEach((v) => r.style.removeProperty(v));
  const app = $('#app'); if (app) app.style.zoom = { s: 0.9, m: 1, l: 1.1, xl: 1.22 }[t.size] || 1;
  if ($('#brandLogo')) $('#brandLogo').textContent = t.avatar || '🦊';
  document.querySelectorAll('.msg.assistant > .av').forEach((x) => { x.textContent = t.avatar || '🦊'; });
}
function setTheme(p) { const t = { ...getTheme(), ...p }; try { localStorage.setItem(THEME_KEY, JSON.stringify(t)); } catch (e) {} applyTheme(t); renderThemePop(); renderPz(); }
applyTheme(getTheme());
if (window.matchMedia) window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(getTheme()));
const ACCENTS = [['fox', '#ff8a3d', 'Zorro'], ['violet', '#8b6cff', 'Violeta'], ['blue', '#2f86ff', 'Azul'], ['green', '#18b97f', 'Verde'], ['pink', '#e94c9a', 'Rosa'], ['mono', 'linear-gradient(135deg,#fff 50%,#111 50%)', 'Blanco y negro']];
const THEMES = [['auto', '🖥️ Sistema'], ['dark', '🌙 Oscuro'], ['light', '☀️ Claro'], ['black', '⚫ Negro']];
const swatches = (t) => ACCENTS.map(([k, c, n]) => `<i data-ac="${k}" title="${n}" style="background:${c}" class="${!t.custom && t.accent === k ? 'on' : ''}"></i>`).join('') + `<label class="custom ${t.custom ? 'on' : ''}" title="Color personalizado" style="${t.custom ? 'background:' + t.custom : ''}"><input type="color" id="customColor" value="${t.custom || '#ff8a3d'}">${t.custom ? '' : '+'}</label>`;
function renderThemePop() {
  const pop = $('#themePop'); if (!pop || pop.hidden) return;
  const t = getTheme();
  pop.innerHTML = `<h4>Tema</h4><div class="opts">${THEMES.map(([k, l]) => `<button data-th="${k}" class="${t.theme === k ? 'on' : ''}">${l}</button>`).join('')}</div><h4>Color</h4><div class="sw">${swatches(t)}</div><button class="ghost more" id="pzOpen">⚙ Más opciones de personalización…</button>`;
}
// Panel completo de personalización (se abre con el logo de Kitsu o desde «Tema»)
const seg = (key, opts, t) => `<div class="pzseg">${opts.map(([v, l]) => `<button data-pz="${key}" data-v="${v}" class="${String(t[key]) === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
function renderPz() {
  const box = $('#pzPanel'); if (!box || $('#pzVeil').hidden) return;
  const t = getTheme(); const L = (S.settings && S.settings.langs) || {}; const cur = (S.settings && S.settings.langEff) || 'es';
  box.innerHTML = `<div class="pzh"><span class="pzl">${esc(t.avatar)}</span><div><b>Personalizar Kitsu</b><div class="muted sm">Se guarda en este PC y se aplica también al lanzador</div></div><div class="grow"></div><button class="x" id="pzClose" title="Cerrar (Esc)">✕</button></div>
  <div class="pzbody">
    <section><h4>Apariencia</h4>
      <label>Tema</label>${seg('theme', THEMES, t)}
      <label>Color de acento</label><div class="sw big">${swatches(t)}</div>
      <label>Fondo</label>${seg('bg', [['plain', 'Liso'], ['glow', 'Resplandor'], ['aurora', 'Aurora'], ['grid', 'Cuadrícula']], t)}
      <label>Esquinas</label>${seg('corners', [['round', 'Redondeadas'], ['soft', 'Suaves'], ['square', 'Rectas']], t)}
    </section>
    <section><h4>Texto y espacio</h4>
      <label>Tamaño</label>${seg('size', [['s', 'Pequeño'], ['m', 'Normal'], ['l', 'Grande'], ['xl', 'Muy grande']], t)}
      <label>Tipo de letra</label>${seg('font', [['segoe', 'Segoe UI'], ['system', 'Sistema'], ['rounded', 'Redondeada'], ['mono', 'Monoespaciada']], t)}
      <label>Densidad</label>${seg('density', [['cozy', 'Cómoda'], ['compact', 'Compacta']], t)}
    </section>
    <section><h4>Chat</h4>
      <label>Razonamiento del modelo</label>${seg('think', [['fold', 'Plegado'], ['open', 'Abierto'], ['hide', 'Oculto']], t)}
      <label>Mensajes</label>${seg('bubbles', [['card', 'Tarjetas'], ['minimal', 'Minimalista']], t)}
      <label>Ancho del chat</label>${seg('width', [['normal', 'Normal'], ['wide', 'Ancho'], ['full', 'Completo']], t)}
      <label>Avatar de Kitsu</label>${seg('avatar', [['🦊', '🦊'], ['🐺', '🐺'], ['🐱', '🐱'], ['🐼', '🐼'], ['🤖', '🤖'], ['✨', '✨']], t)}
      <label>Animaciones</label>${seg('motion', [['on', 'Activadas'], ['off', 'Reducidas']], t)}
    </section>
    <section><h4>Zorro del escritorio</h4>
      <label>Al hacer clic en Kitsu</label><div class="pzseg">${[['chat', '💬 Abrir el chat'], ['launcher', '🚀 Abrir el lanzador'], ['none', '🙈 No abrir nada']].map(([v, l]) => `<button data-fox="${v}" class="${((S.settings && S.settings.foxClick) || 'chat') === v ? 'on' : ''}">${l}</button>`).join('')}</div>
      <p class="muted sm">Clic derecho siempre abre el lanzador con todas las funciones.</p>
    </section>
    <section><h4>Idioma del asistente</h4><p class="muted sm">Kitsu responde, razona y te explica lo que hace en este idioma. «Automático» usa el de tu Windows.</p>
      <div class="pzlangs"><button data-lang="" class="${!(S.settings && S.settings.lang) ? 'on' : ''}"><span class="lc">AUTO</span>Windows</button>${Object.entries(L).map(([k, v]) => `<button data-lang="${k}" class="${S.settings && S.settings.lang === k ? 'on' : ''}"><span class="lc">${k.toUpperCase()}</span>${esc(v.name)}</button>`).join('')}</div>
      <p class="muted sm">Ahora: <b>${esc((L[cur] || {}).name || cur)}</b></p>
    </section>
    <div class="row"><button class="ghost" id="pzReset">Restablecer todo</button></div>
  </div>`;
}
function openPz() { $('#themePop').hidden = true; $('#langPop').hidden = true; $('#pzVeil').hidden = false; renderPz(); }
function closePz() { $('#pzVeil').hidden = true; }
function renderLangPop() {
  const pop = $('#langPop'); if (!pop || pop.hidden) return;
  const L = (S.settings && S.settings.langs) || {};
  pop.innerHTML = `<h4>Idioma del asistente</h4><div class="langlist"><button data-lang="" class="${!S.settings.lang ? 'on' : ''}"><span class="lc">AUTO</span>Automático (Windows)</button>${Object.entries(L).map(([k, v]) => `<button data-lang="${k}" class="${S.settings.lang === k ? 'on' : ''}"><span class="lc">${k.toUpperCase()}</span>${esc(v.name)}</button>`).join('')}</div>`;
}
function updateLangLbl() { const c = (S.settings && S.settings.langEff) || 'es'; $('#langLbl').textContent = c.toUpperCase(); $('#langBtn').title = 'Idioma del asistente: ' + (((S.settings.langs || {})[c] || {}).name || c); }
async function setLang(code) { S.settings = await call('setSettings', { lang: code }); updateLangLbl(); renderLangPop(); renderPz(); toast('🌐 Kitsu responderá en ' + ((S.settings.langs[S.settings.langEff] || {}).name || S.settings.langEff)); }
document.addEventListener('input', (e) => { if (e.target.id === 'customColor') setTheme({ custom: e.target.value }); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#pzVeil').hidden) closePz(); });
document.addEventListener('click', (e) => {
  if (e.target.closest('#brandBtn') || e.target.closest('#pzOpen')) { openPz(); return; }
  if (e.target.id === 'pzClose' || e.target.id === 'pzVeil') { closePz(); return; }
  if (e.target.id === 'pzReset') { try { localStorage.removeItem(THEME_KEY); } catch (er) {} applyTheme(getTheme()); renderPz(); return; }
  if (e.target.closest('#themeBtn')) { const pop = $('#themePop'); pop.hidden = !pop.hidden; $('#langPop').hidden = true; renderThemePop(); return; }
  if (e.target.closest('#langBtn')) { const pop = $('#langPop'); pop.hidden = !pop.hidden; $('#themePop').hidden = true; renderLangPop(); return; }
  const inside = !!e.target.closest('#themePop, #langPop, #pzPanel');   // antes de volver a pintar
  const lg = e.target.closest('[data-lang]'); if (lg) { setLang(lg.dataset.lang); }
  const fx = e.target.closest('[data-fox]'); if (fx) { call('setSettings', { foxClick: fx.dataset.fox }).then((st) => { S.settings = st; renderPz(); toast('Clic en Kitsu: ' + fx.textContent.trim()); }); }
  const pz = e.target.closest('[data-pz]'); if (pz) setTheme({ [pz.dataset.pz]: pz.dataset.v });
  const th = e.target.closest('[data-th]'); if (th) setTheme({ theme: th.dataset.th });
  const ac = e.target.closest('[data-ac]'); if (ac) setTheme({ accent: ac.dataset.ac, custom: '' });
  if (e.target.closest('.custom') && !e.target.matches('input')) return;
  if (!inside) { $('#themePop').hidden = true; $('#langPop').hidden = true; }
});

// ---------------- Tarjeta de hardware: icono de GPU según el fabricante + uso en vivo ----------------
function gpuVendor(name) {
  const n = String(name || '').toLowerCase();
  if (/nvidia|geforce|rtx|gtx|quadro|tesla/.test(n)) return { id: 'nvidia', label: 'NVIDIA', color: '#76b900' };
  if (/amd|radeon|\brx\b/.test(n)) return { id: 'amd', label: 'AMD', color: '#ed1c24' };
  if (/intel|arc|iris|uhd/.test(n)) return { id: 'intel', label: 'Intel', color: '#0b74d6' };
  if (/apple|m[1-4]/.test(n)) return { id: 'apple', label: 'Apple', color: '#a2aaad' };
  return { id: 'cpu', label: 'CPU', color: '#8b93a7' };
}
// Icono propio (tarjeta gráfica genérica) coloreado con el color del fabricante
const gpuIcon = (c) => `<svg viewBox="0 0 48 32" class="gpuico" aria-hidden="true"><rect x="2" y="5" width="40" height="22" rx="4" fill="${c}" opacity=".18" stroke="${c}" stroke-width="2"/><circle cx="15" cy="16" r="6.5" fill="none" stroke="${c}" stroke-width="2"/><circle cx="15" cy="16" r="2" fill="${c}"/><circle cx="31" cy="16" r="6.5" fill="none" stroke="${c}" stroke-width="2"/><circle cx="31" cy="16" r="2" fill="${c}"/><rect x="42" y="10" width="4" height="12" rx="1" fill="${c}"/><rect x="8" y="27" width="22" height="3" rx="1" fill="${c}"/></svg>`;
let LIVE = null;
function renderHwMini() {
  const h = S.hw; if (!h) return;
  const name = (h.gpuName || '').replace(/^(NVIDIA GeForce|NVIDIA|AMD Radeon|Intel\(R\))\s*/i, '') || 'Sin GPU dedicada';
  const v = gpuVendor(h.gpuName);
  const g = LIVE && LIVE.gpu; const used = g ? g.vramUsed : 0, tot = (g && g.vramTotal) || h.vram || 0;
  const ramPct = Math.round((1 - h.ram.free / h.ram.total) * 100);
  const m = LIVE && LIVE.model;
  $('#hwMini').innerHTML = `<div class="hwcard" style="--vc:${v.color}">
    <div class="hwtop">${gpuIcon(v.color)}<div class="hwn"><span class="vend">${v.label}</span><b>${esc(name)}</b></div>${g && g.util != null ? `<span class="util" title="Uso de la GPU">${g.util}%</span>` : ''}</div>
    ${tot ? `<div class="hwl"><span>VRAM</span><span>${used ? fmtB(used) + ' / ' : ''}${fmtB(tot)}</span></div><div class="bar v"><i style="width:${used && tot ? Math.round(used / tot * 100) : 0}%"></i></div>` : ''}
    <div class="hwl"><span>RAM</span><span>${fmtB(h.ram.total - h.ram.free)} / ${fmtB(h.ram.total)}</span></div><div class="bar"><i style="width:${ramPct}%"></i></div>
    <div class="hwact"><button id="hwFree" title="Descarga la IA de la GPU y recupera RAM">🧹 Liberar memoria</button><button id="hwStore" title="Qué ocupa más, basura y duplicados">💾 Almacenamiento</button></div>
    ${m ? `<div class="hwai" title="Dónde está cargada la IA ahora mismo"><span>🧠 ${esc(m.name.replace(/:latest$/, ''))}</span><span class="${m.gpuPct >= 95 ? 'okc' : m.gpuPct >= 70 ? 'warnc' : 'badc'}">${m.gpuPct}% GPU${LIVE.ctx ? ' · ' + Math.round(LIVE.ctx / 1024) + 'k' : ''}</span></div>` : '<div class="hwai muted"><span>🧠 IA en reposo</span></div>'}
  </div>`;
}
document.addEventListener('click', async (e) => {
  if (e.target.id === 'hwStore') { call('openStorage', {}); return; }
  if (e.target.id !== 'hwFree') return;
  const b = e.target; b.disabled = true; b.textContent = 'Liberando…';
  try { const r = await call('freeMemory', {}); toast(`🧹 RAM +${fmtB(r.ramFreed)} libres · VRAM −${fmtB(r.vramFreed)}`); } catch (er) { toast(er.message, true); }
  b.disabled = false; b.textContent = '🧹 Liberar memoria'; pollLive();
});
async function pollLive() { if (document.hidden) return; try { LIVE = await call('gpuLive'); renderHwMini(); } catch (e) {} }
setInterval(pollLive, 5000);

// ---------------- Motores de agente (Kitsu · OpenCode · Aider · Cline) ----------------
let ENG = null;
async function loadEngines() {
  try { ENG = await call('engines'); } catch (e) { return; }
  const curE = S.settings.projEngine || 'kitsu';
  $('#engineSel').innerHTML = Object.values(ENG).filter((x) => x.id !== 'cline').map((x) => `<option value="${x.id}" ${x.installed ? '' : 'disabled'}>${esc(x.icon)} ${esc(x.name)}${x.installed ? '' : ' (no instalado)'}</option>`).join('');
  $('#engineSel').value = ENG[curE] && ENG[curE].installed && curE !== 'cline' ? curE : 'kitsu';
  $('#engGrid').innerHTML = Object.values(ENG).map((x) => `<div class="eng ${x.id === $('#engineSel').value ? 'on' : ''}"><div class="eh"><span class="ei">${esc(x.icon)}</span><b>${esc(x.name)}</b><span class="chip">${esc(x.kind)}</span><div class="grow"></div>${x.installed ? '<span class="chip ok">✔ listo</span>' : '<span class="chip warn">no instalado</span>'}</div><p>${esc(x.desc)}</p>
    <div class="er">${x.installed ? (x.id !== 'cline' ? `<button class="${x.id === $('#engineSel').value ? 'ghost' : 'primary'}" data-euse="${x.id}">${x.id === $('#engineSel').value ? '● En uso en 🤖 Agente' : 'Usar en 🤖 Agente'}</button>` : '') + (x.id !== 'kitsu' ? `<button class="ghost" data-eopen="${x.id}">${x.id === 'cline' ? 'Abrir en VS Code' : 'Abrir en terminal'}</button>` : '') : `<button class="primary" data-einst="${x.id}" ${x.needs ? 'disabled title="Necesita ' + esc(x.needs) + '"' : ''}>Instalar${x.size ? ' · ~' + Math.round(x.size * 1000) + ' MB' : ''}</button>${x.needs ? `<span class="muted sm">Necesita ${esc(x.needs)}</span>` : ''}`}${x.site ? `<button class="ghost" data-eweb="${esc(x.site)}">Web</button>` : ''}</div></div>`).join('');
  setMode(S.mode);
}
$('#engineSel').addEventListener('change', async () => { S.settings = await call('setSettings', { projEngine: $('#engineSel').value }); setMode(S.mode); loadEngines(); });
document.addEventListener('click', async (e) => {
  const lf = e.target.closest('[data-lopen],[data-lreveal]'); if (lf) { call('openLocal', { file: lf.dataset.lopen || lf.dataset.lreveal, reveal: !!lf.dataset.lreveal }).catch((er) => toast(er.message, true)); return; }
  const b = e.target.closest('[data-euse],[data-eopen],[data-einst],[data-eweb]'); if (!b) return;
  if (b.dataset.euse) { S.settings = await call('setSettings', { projEngine: b.dataset.euse }); toast('Motor del modo Agente: ' + ENG[b.dataset.euse].name); loadEngines(); }
  if (b.dataset.eweb) call('openExternal', { url: b.dataset.eweb });
  if (b.dataset.eopen) { try { const r = await call('engineOpen', { id: b.dataset.eopen, projectId: S.pid, model: $('#modelSel').value }); toast(r.hint || 'Abierto en una ventana nueva'); } catch (er) { toast(er.message, true); } }
  if (b.dataset.einst) { const ok = await call('engineInstall', { id: b.dataset.einst }).catch((er) => { toast(er.message, true); return false; }); if (ok) { toast('Instalando… Kitsu lo detecta solo al terminar.'); let n = 0; const iv = setInterval(async () => { n++; await loadEngines(); if ((ENG[b.dataset.einst] && ENG[b.dataset.einst].installed) || n > 60) { clearInterval(iv); if (ENG[b.dataset.einst].installed) toast('✔ ' + ENG[b.dataset.einst].name + ' instalado'); } }, 10000); } }
});

(async function init() {
  let st;
  try { st = await call('init'); } catch (e) { toast(e.message, true); return; }
  S.projects = st.projects; S.settings = st.settings; S.claude = st.claude;
  updateLangLbl();
  $('#thinkChk').checked = !!S.settings.projThink;
  $('#ollamaState').className = 'ollama ' + (st.ollama ? 'on' : 'off');
  setMode('auto');
  const last = localStorage.getItem('pj:last');
  const pick = S.projects.find((p) => p.id === last) || S.projects[0];
  if (pick) await selectProject(pick.id); else { renderProjects(); renderFeed(); }
  loadModels().catch(() => {});
  loadEngines().catch(() => {});
  loadHw().catch(() => {});
  if (st.running) { setRunning(true, { mode: 'agent', model: '…' }); }
  K.send('pj:ready');
  setInterval(() => call('models').then((m) => { $('#ollamaState').className = 'ollama ' + (m.up ? 'on' : 'off'); }).catch(() => {}), 30000);
})();
