// Modo Proyecto de Kitsu: orquesta proyectos, agente, chat de trabajo, modelos, banco de pruebas,
// GitHub, Claude Code opcional y automatizaciones. 100 % local sobre Ollama; nunca cambia a la nube.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { createWorkspace, scrub, which } = require('./workspace');
const { refreshPath } = require('../envpath');
const { execFile } = require('child_process');
const agent = require('./agent');
const models = require('./models');
const hw = require('./hw');
const bench = require('./bench');
const knowledge = require('./knowledge');
const createStore = require('./store');
const { createWeb, GROUNDED_SYS } = require('./web');
const engines = require('./engines');
const vision = require('./vision');
const finder = require('./finder');
const router = require('./router');
const { createPcWorkspace } = require('./pc');

const CHAT_SYS = `Eres Kitsu, un asistente experto que trabaja 100 % en local en el PC del usuario. Ayudas con cualquier tarea: escribir y editar textos (correos, informes, guiones, publicaciones), analizar documentos, datos e imágenes, programar y explicar código, traducir, hacer lluvia de ideas, debatir enfoques y enseñar paso a paso.
Responde en el idioma del usuario (español por defecto), con estructura clara (títulos, listas, tablas en Markdown y bloques de código cuando ayuden). Sé completo pero sin relleno. Si usas los archivos del proyecto, di de cuál sale la información.
PRECISIÓN: nunca inventes datos, cifras, fechas, nombres, versiones, precios, enlaces ni citas. Si no lo sabes con seguridad, dilo claramente. Si la respuesta depende de información actual (noticias, precios, versiones, resultados, quién ocupa un cargo…) y no tienes fuentes web en el contexto, avisa de que tu conocimiento puede estar desactualizado y sugiere activar 🌐 Internet.`;
const LANG = require('../lang');
const langOf = () => { const c = (typeof cfgRef === 'function' ? cfgRef() : {}); return c.lang || c.langEff || 'es'; };
let cfgRef = null;
const today = () => { const d = new Date(); return d.toLocaleDateString('es', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }) + ', ' + d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' }); };

const DESIGN_SYS = `

MODO DISEÑO: el usuario quiere un diseño visual (logo, póster, tarjeta, página web, interfaz, banner, infografía…).
- Entrega UN SOLO documento HTML completo y autocontenido dentro de un bloque \`\`\`html … \`\`\`.
- Todo en línea: CSS en <style>, gráficos y logos como <svg> dibujados a mano. Sin JavaScript, sin imágenes externas, sin fuentes web ni enlaces a CDN.
- Calidad profesional: composición equilibrada, jerarquía tipográfica clara (font-family del sistema: 'Segoe UI', system-ui, sans-serif), paleta armónica de 3-5 colores, buen espaciado, esquinas y sombras suaves, adaptable a pantallas pequeñas. Usa animaciones CSS sutiles si aportan.
- Usa textos reales y coherentes con lo pedido (nada de lorem ipsum).
- Después del bloque, en 2-3 frases: la idea del diseño, la paleta usada y 2 variaciones que puedes hacer.`;
const CREATIVE_SYS = `

MODO CREATIVO: sé original, sorprendente y concreto. Evita los clichés, da voz y ritmo, usa imágenes sensoriales. Si piden ideas, da variedad real (distintos enfoques y tonos) con un título corto para cada una. Ofrece al final una o dos direcciones para seguir.`;

module.exports = function createProject(ctx) {
  // ctx: dataDir, send(ev), getConfig(), setConfig(patch), isGaming(), ensureOllama(), pickFolder(), pickFiles(), openPath(p), openExternal(u), notify(t,b), say(t), pythonExe()
  const store = createStore(ctx.dataDir);
  const benchFile = path.join(store.root, 'banco-de-pruebas.json');
  const checkFile = path.join(store.root, 'prueba-herramientas.json');
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  let toolChecks = readJson(checkFile, {});
  let hwCache = null, hwAt = 0;
  let run = null;            // tarea en curso: { abort, ws, projectId, threadId }
  let benchRun = null, pullRun = null;
  const pending = new Map(); // confirmaciones pendientes
  const emit = (ev) => { try { ctx.send(ev); } catch (e) {} };
  const cfg = () => ctx.getConfig() || {};
  cfgRef = cfg;

  // ---- node para proyectos aunque Node.js no esté instalado: usa el motor de Kitsu ----
  let nodeShim = '';
  function ensureNodeShim() {
    if (nodeShim !== '') return nodeShim || undefined;
    nodeShim = null;
    if (!which('node') && process.versions.electron) {
      try {
        const dir = path.join(store.root, 'node-shim'); fs.mkdirSync(dir, { recursive: true });
        if (process.platform === 'win32') fs.writeFileSync(path.join(dir, 'node.cmd'), `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" %*\r\n`);
        else { fs.writeFileSync(path.join(dir, 'node'), `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 exec "${process.execPath}" "$@"\n`); fs.chmodSync(path.join(dir, 'node'), 0o755); }
        nodeShim = dir;
      } catch (e) {}
    }
    return nodeShim || undefined;
  }

  async function hwInfo(force) {
    if (!force && hwCache && Date.now() - hwAt < 60000) { hwCache.ram.free = os.freemem(); return hwCache; }
    hwCache = await hw.probe(); hwAt = Date.now(); return hwCache;
  }

  // ---- Elegir modelo y ajustes según la memoria real ----
  async function plan(modelName, wanted) {
    const inst = await models.installed().catch(() => []);
    const m = inst.find((x) => x.name === modelName);
    if (!m) throw new Error(inst.length ? `El modelo "${modelName}" no está instalado. Elige uno de: ${inst.map((x) => x.name).join(', ')}` : 'No hay modelos instalados en Ollama. Descarga uno desde la pestaña Modelos.');
    const info = await hwInfo();
    const c = cfg();
    const fit = hw.fit(m.size, info, 8192);
    let numCtx = c.projCtx && c.projCtx !== 'auto' ? +c.projCtx : (c.ollamaCtx && !c.lowResource ? +c.ollamaCtx : hw.recommendCtx(m.size, info, wanted || 16384, m.ctx || 32768));
    if (c.ollamaNumCtx && c.lowResource) numCtx = Math.min(numCtx, Math.max(2048, +c.ollamaNumCtx));
    const threads = parseInt(c.ollamaThreads, 10) || 0;
    const keepAlive = (ctx.isGaming && ctx.isGaming()) ? 0 : c.lowResource ? '2m' : (c.ollamaKeepAlive || '30m');   // cargado entre pasos de la misma tarea
    let warn = '';
    if (fit.where === 'no') {
      numCtx = 2048;
      const smaller = inst.filter((x) => x.size < m.size * 0.6).sort((a, b) => b.size - a.size)[0];
      warn = `Poca memoria libre para ${m.name} (${hw.fmt(fit.need)} necesarios). Reduje el contexto a 2048` + (smaller ? `; te sugiero ${smaller.name}.` : '.');
    } else if (fit.where === 'cpu') warn = `${m.name} no cabe en la GPU: irá por CPU/RAM (más lento).`;
    return { model: m, numCtx, numThread: threads || undefined, keepAlive, fit, warn, info };
  }

  function confirm(req) {
    if (run && run.unattended) return Promise.resolve(false);
    return new Promise((resolve) => {
      const id = 'c' + Date.now() + Math.random().toString(36).slice(2, 6);
      pending.set(id, resolve);
      emit({ type: 'confirm', id, ...req });
    });
  }

  function workspaceFor(p, extraHooks = {}) {
    if (!p.folder) throw new Error('Este proyecto no tiene carpeta. Elige una carpeta para usar el agente.');
    const ws = createWorkspace(p.folder, { confirm, nodeShim: ensureNodeShim(), onEvent: (e) => emit({ ...e, projectId: p.id }), ...extraHooks });
    if (cfg().projWeb !== false) Object.assign(ws.tools, createWeb({ signal: extraHooks.signal, onEvent: (e) => emit({ ...e, projectId: p.id }) }));
    return ws;
  }

  // ---------- Enviar un mensaje (agente o chat) ----------
  async function send({ projectId, threadId, text, mode = 'auto', attachments = [], model, reviewer, think, web, engine, unattended = false }) {
    if (run) throw new Error('Ya hay una tarea en marcha. Pulsa Detener o espera a que termine.');
    const p = store.get(projectId); if (!p) throw new Error('Proyecto no encontrado');
    const up = await (ctx.ensureOllama ? ctx.ensureOllama() : models.up());
    if (!up) throw new Error('Ollama no responde en 127.0.0.1:11434. Ábrelo (o instálalo) y vuelve a intentarlo. Kitsu nunca usa la nube.');
    const c = cfg();
    let modelName = model && model !== 'auto' ? model : (model === 'auto' ? '' : (p.model || c.projModel || ''));
    let t = threadId ? store.thread(projectId, threadId) : null;
    if (!t) t = store.newThread(projectId, { title: String(text).slice(0, 60) || 'Conversación', mode });
    if (t.messages.length === 0) t.title = String(text).replace(/\s+/g, ' ').slice(0, 70) || t.title;
    t.mode = mode;
    // Adjuntos de este mensaje
    const att = [];
    for (const f of attachments || []) { try { att.push(await knowledge.extract(f, { python: ctx.pythonExe && ctx.pythonExe() })); } catch (e) { att.push({ name: path.basename(f), error: e.message }); } }
    // ---- Enrutado inteligente: qué hacer y con qué modelo ----
    let routeInfo = null;
    if (mode === 'auto' || !modelName) {
      const inst = await models.installed().catch(() => []);
      const info = await hwInfo().catch(() => null);
      let files = []; try { if (p.folder) files = createWorkspace(p.folder, {}).listFiles().slice(0, 4000); } catch (e) {}
      const cls = router.classify(text, { attachments: att, hasFolder: !!p.folder, files });
      if (mode !== 'auto' && !(mode === 'chat' && ((cls.route === 'pc' && !att.length) || cls.route === 'translate'))) cls.route = mode === 'agent' ? 'agent' : (att.some((a) => a.image) ? 'vision' : att.some((a) => a.text) ? 'docs' : 'chat');
      cls.goal = /optimiz|arregl|soluciona|haz que|hasta que|repara|parche|port(ea|ar)?\b|no (abre|inicia|arranca|funciona)|crash|fps|lento|compila|programa|c[oó]digo/i.test(text);
      cls.think = think !== undefined ? !!think : !!c.projThink;
      const pick = router.chooseModel(cls, inst, { fitOf: info ? (size) => hw.fit(size, info) : null, bench: readJson(benchFile, null), fallback: c.ollamaModel, preferred: c.mainModel, agentModel: c.agentModel });
      if (mode === 'auto') { mode = cls.route === 'agent' ? 'agent' : 'chat'; if (cls.web && web === undefined) web = true; }
      if (!modelName) modelName = pick.model || c.ollamaModel;
      routeInfo = { needFolder: !!cls.needFolder, target: cls.target, route: cls.route, label: router.LABEL[cls.route] || cls.route, why: cls.why, web: !!web && mode === 'chat', model: modelName, modelWhy: model && model !== 'auto' ? 'elegido por ti' : pick.reason, noVision: !!pick.noVision };
    }
    // El agente necesita una carpeta y este proyecto (p. ej. «Chat rápido») no tiene: buscarla en tu PC y ofrecerla
    if (!p.folder && !(att && att.length) && (mode === 'agent' || (routeInfo && routeInfo.needFolder))) {
      let repos = []; try { const a = await ghAccount(); if (a && a.user) repos = await ghRepos({}).catch(() => []); } catch (e) {}
      const cands = await finder.findFolders(text, { projects: store.list(), repos: Array.isArray(repos) ? repos : [] }).catch(() => []);
      t.messages.push({ role: 'user', content: text, mode: 'agent', at: Date.now(), attachments: [] });
      const msg = { role: 'assistant', at: Date.now(), model: modelName, route: routeInfo, folderPick: { text, candidates: cands },
        content: cands.length ? 'Para trabajar como agente necesito entrar en la carpeta. Encontré estas en tu PC — elige una (o otra) y empiezo:' : 'Para trabajar como agente necesito la carpeta del juego, app o proyecto. No la encontré por el nombre: elígela y empiezo.' };
      t.messages.push(msg); store.saveThread(projectId, t);
      emit({ type: 'run-start', projectId, threadId: t.id, mode: 'agent', model: modelName, title: t.title, route: routeInfo });
      setTimeout(() => emit({ type: 'run-end', projectId, threadId: t.id, message: msg }), 30);
      return { threadId: t.id, folderPick: true };
    }
    t.mode = mode;
    const userMsg = { role: 'user', content: text, mode, at: Date.now(), attachments: att.map((a) => ({ name: a.name, kind: a.kind, error: a.error || '', chars: (a.text || '').length })) };
    t.messages.push(userMsg); store.saveThread(projectId, t);
    const abort = new AbortController();
    const myRun = run = { abort, projectId, threadId: t.id, unattended, ws: null, model: modelName };
    emit({ type: 'run-start', projectId, threadId: t.id, mode, model: modelName, title: t.title, route: routeInfo });
    if (routeInfo) emit({ type: 'route', projectId, ...routeInfo });
    (async () => {
      let result;
      try {
        // «Razonar» con el modelo principal instruct → usa su variante que razona (si está instalada)
        const route0 = routeInfo ? routeInfo.route : router.classify(text, { attachments: att }).route;
        if ((think !== undefined ? think : c.projThink) && c.thinkModel && modelName === c.mainModel && mode !== 'agent' && !['pc', 'translate', 'agent', 'vision'].includes(route0)) { modelName = c.thinkModel; emit({ type: 'note', projectId, text: '💭 Razonar activado: uso ' + c.thinkModel + ' (más lento, piensa antes de responder)' }); }
        if (c.agentModel && modelName === c.agentModel) {
          try { const ps = await fetch('http://127.0.0.1:11434/api/ps', { signal: AbortSignal.timeout(2500) }).then((r) => r.json()); if (!(ps.models || []).some((m) => m.name === modelName || m.model === modelName)) emit({ type: 'note', projectId, text: '🧠 Cargando ' + modelName + ' (Qwen4, 26 GB en GPU + RAM): la primera vez tarda ~40-60 s; luego responde a ~40 tokens/s.' }); } catch (e) {}
        }
        const pl = await plan(modelName, mode === 'agent' ? 16384 : 8192);
        emit({ type: 'plan', projectId, model: modelName, numCtx: pl.numCtx, fit: pl.fit.label, where: pl.fit.where, warn: pl.warn, client: 'Kitsu Agente', location: 'local · 127.0.0.1:11434' });
        const eng = engine || c.projEngine || 'kitsu';
        if (mode === 'agent' && eng !== 'kitsu' && p.folder) {
          result = await runEngine(eng, p, t, text, pl, { abort }).catch((e) => ({ role: 'assistant', content: e.message, error: true, engine: { id: eng, name: eng, ok: false, files: [], code: -1, log: e.message }, model: modelName, at: Date.now() }));
          // Si el motor externo falló sin tocar nada, el agente de Kitsu lo intenta para que la tarea se logre igual
          const failedTools = /✗ |Error: File|"name"\s*:\s*"(edit|write|bash|read)"/.test(result.engine.log || '');
          if ((!result.engine.ok || failedTools) && !result.engine.files.length && !abort.signal.aborted) {
            emit({ type: 'note', projectId, text: (engines.ENGINES[eng] || { name: eng }).name + ' no pudo con la tarea; la intento con Kitsu Agente.' });
            const r2 = await runAgent(p, t, text, att, pl, { reviewer: reviewer !== undefined ? reviewer : (p.reviewer || c.projReviewer), think: think !== undefined ? think : !!c.projThink, abort });
            const pre = `_${(engines.ENGINES[eng] || { name: eng }).name} no lo consiguió (código ${result.engine.code}); lo hizo Kitsu Agente._\n\n`; r2.content = pre + r2.content; if (r2.report) r2.report.summary = pre + (r2.report.summary || ''); result = r2;
          }
        }
        else if (mode === 'agent') result = await runAgent(p, t, text, att, pl, { reviewer: reviewer !== undefined ? reviewer : (p.reviewer || c.projReviewer), think: think !== undefined ? think : !!c.projThink, abort });
        else {
          const style = routeInfo ? routeInfo.route : router.classify(text, { attachments: att }).route;
          if (style === 'translate' && ctx.translateFile) result = await runTranslate(p, text, attachments || [], (routeInfo && routeInfo.target) || router.targetLang(router.norm(text)) || LANG.LANGS[langOf()].tl, { abort });
          else if (style === 'pc' && cfg().pcAccess !== false) result = await runPc(p, t, text, att, pl, { abort, web: c.projWeb !== false });
          else result = await runChat(p, t, text, att, pl, { think: think !== undefined ? think : !!c.projThink, web: !!web && c.projWeb !== false, abort, style });
        }
      } catch (e) {
        result = { role: 'assistant', content: 'No pude completar la tarea: ' + (e.message || e), error: true, model: modelName, at: Date.now() };
        emit({ type: 'error', projectId, text: result.content });
      }
      const t2 = store.thread(projectId, t.id) || t;
      if (routeInfo) result.route = routeInfo;
      t2.messages.push(result); store.saveThread(projectId, t2);
      if (!myRun.forcedEnd) emit({ type: 'run-end', projectId, threadId: t.id, message: result });
      else emit({ type: 'thread-updated', projectId, threadId: t.id });
      if (unattended && ctx.notify) ctx.notify('Kitsu · ' + p.name, String(result.content || '').slice(0, 180));
      if (run === myRun) run = null;
    })();
    return { threadId: t.id };
  }

  async function runAgent(p, t, text, att, pl, { reviewer, think, abort }) {
    const ws = workspaceFor(p, { signal: abort.signal });
    run.ws = ws;
    // Historial corto: tareas anteriores y sus resúmenes, para poder pedir "ahora haz X" sobre lo mismo.
    const history = [];
    for (const m of t.messages.slice(0, -1).slice(-8)) history.push({ role: m.role, content: String(m.report ? (m.report.summary + (m.report.verification ? '\nVerificación: ' + m.report.verification : '')) : m.content).slice(0, 1500) });
    let task = text;
    if (p.instructions) task = `Instrucciones del proyecto: ${p.instructions}\n\nTarea: ${text}`;
    const docs = att.filter((a) => a.text).map((a) => `--- Adjunto: ${a.name} ---\n${a.text.slice(0, 12000)}`);
    if (docs.length) task += '\n\n' + docs.join('\n\n');
    const report = await agent.runTask({ ws, task, lang: langOf(), model: pl.model.name, numCtx: pl.numCtx, numThread: pl.numThread, keepAlive: pl.keepAlive, think, maxSteps: +cfg().projMaxSteps || 40,
      history, signal: abort.signal, isGaming: () => ctx.isGaming && ctx.isGaming() && !run.ignoreGaming, onEvent: (e) => emit({ ...e, projectId: p.id }) });
    let rev = null;
    if (reviewer && reviewer !== pl.model.name && report.status === 'ok' && !abort.signal.aborted) {
      try {
        const rinfo = (await models.installed()).find((x) => x.name === reviewer);
        if (rinfo) {
          const info = await hwInfo();
          const both = pl.model.size + rinfo.size;
          const alternate = cfg().projAlternate === 'on' || (cfg().projAlternate !== 'off' && both * 1.15 > (info.vram || 0) + info.ram.free * 0.6);
          if (alternate) { emit({ type: 'note', projectId: p.id, text: 'Poca memoria para dos modelos a la vez: descargo ' + pl.model.name + ' y cargo el revisor por turnos.' }); await agent.unloadModel(pl.model.name); }
          rev = await agent.review({ model: reviewer, task: text, report, numCtx: Math.min(8192, pl.numCtx), keepAlive: alternate ? 0 : '5m', signal: abort.signal, onEvent: (e) => emit({ ...e, projectId: p.id }) });
          // Si el revisor encuentra un problema real, el autor tiene UNA ronda para corregirlo.
          if (rev.verdict === 'cambios' && rev.issues.length && !abort.signal.aborted) {
            emit({ type: 'note', projectId: p.id, text: 'El revisor pidió cambios: el modelo principal los atiende.' });
            const fix = await agent.runTask({ ws, task: `${task}\n\nUn revisor encontró estos problemas en tu cambio:\n- ${rev.issues.join('\n- ')}\nCorrígelos, vuelve a verificar y termina.`, lang: langOf(), model: pl.model.name, numCtx: pl.numCtx, numThread: pl.numThread, keepAlive: pl.keepAlive, think, maxSteps: 20, signal: abort.signal, onEvent: (e) => emit({ ...e, projectId: p.id }) });
            fix.firstPass = { summary: report.summary, verification: report.verification };
            Object.assign(report, fix, { ms: report.ms + fix.ms, commands: report.commands.concat(fix.commands) });
          }
        }
      } catch (e) { rev = { model: reviewer, verdict: 'error', issues: [], comment: 'El revisor falló: ' + e.message }; }
    }
    report.review = rev;
    report.numCtx = pl.numCtx; report.fit = pl.fit.label;
    const content = report.summary || (report.status === 'stopped' ? 'Detenido.' : 'Terminé.');
    return { role: 'assistant', content, report: { ...report, transcript: undefined }, model: pl.model.name, at: Date.now() };
  }



  // ---------- Traducir archivos conservando el diseño (Word, Excel, PowerPoint, PDF, imágenes) ----------
  const produced = new Set();
  async function runTranslate(p, text, files, lang, { abort }) {
    const t0 = Date.now(); const done = [], errs = [];
    if (run) run.translating = true;
    for (const f of files) {
      if (abort.signal.aborted) break;
      emit({ type: 'note', projectId: p.id, text: `🌍 Traduciendo ${path.basename(f)} al ${lang}…` });
      try {
        let partial = null, lastInfo = '';
        const out = await ctx.translateFile(f, lang, {
          onProgress: (line) => {
            const m = /^PROG:(.*)$/.exec(line);
            if (m) { try { const j = JSON.parse(m[1]); emit({ type: 'tl-progress', projectId: p.id, file: path.basename(f), done: j.done, total: j.total, eta: j.eta || 0, label: j.label || '' }); } catch (e) {} return; }
            const info = line.replace(/^INFO:/, '').trim();
            if (info && info !== lastInfo && !/no vio texto/.test(info)) { lastInfo = info; emit({ type: 'note', projectId: p.id, text: info }); }
          },
          onPart: (pt) => { partial = pt; produced.add(path.resolve(pt.out)); emit({ type: 'tl-part', projectId: p.id, file: path.basename(f), ...pt }); }
        }).catch((e) => { if (partial) { e.partial = partial; } throw e; });
        produced.add(path.resolve(out));
        let image = '';
        if (/\.(png|jpe?g|webp|bmp|gif)$/i.test(out)) { try { const b = fs.readFileSync(out); if (b.length < 8 * 1024 * 1024) image = 'data:image/' + path.extname(out).slice(1).toLowerCase().replace('jpg', 'jpeg') + ';base64,' + b.toString('base64'); } catch (e) {} }
        done.push({ name: path.basename(out), path: out, from: path.basename(f), image });
      } catch (e) {
        if (e.partial) done.push({ name: path.basename(e.partial.out), path: e.partial.out, from: path.basename(f), image: '', partial: `páginas 1-${e.partial.pages} de ${e.partial.total}` });
        errs.push(`${path.basename(f)}: ${abort.signal.aborted ? 'detenido por ti' + (e.partial ? ` (ya traducidas las páginas 1-${e.partial.pages}; el archivo se guardó así)` : '') : e.message}`);
      }
    }
    const content = (done.length ? `Listo: ${done.length === 1 ? 'tu archivo traducido' : done.length + ' archivos traducidos'} al **${lang}**, con el mismo diseño. El original no se tocó.\n\n` + done.map((d) => `- **${d.name}** _(de ${d.from})_\n  \`${d.path}\``).join('\n') : 'No pude traducir los archivos.') +
      (errs.length ? '\n\n**Problemas:**\n' + errs.map((e) => '- ' + e).join('\n') : '');
    return { role: 'assistant', content, files: done, model: cfg().ollamaModel || '', at: Date.now(), stats: { ms: Date.now() - t0 } };
  }

  // ---------- Motores externos (OpenCode, Aider) con tu Ollama ----------
  function changedSince(folder, since) {
    const out = []; const SKIP = /(^|[\\/])(node_modules|\.git|dist|build|out|\.next|__pycache__|\.venv|venv)([\\/]|$)/;
    const walk = (d, depth) => { if (depth > 8 || out.length > 200) return; let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch (e) { return; }
      for (const e of ents) { const f = path.join(d, e.name); if (SKIP.test(f)) continue; if (e.isDirectory()) walk(f, depth + 1); else { try { if (fs.statSync(f).mtimeMs >= since - 500) out.push(path.relative(folder, f)); } catch (er) {} } } };
    walk(folder, 0); return out.filter((f) => !/^\.aider|opencode\.json$/.test(f));
  }
  function gitDiff(folder) {
    return new Promise((res) => { if (!fs.existsSync(path.join(folder, '.git'))) return res(''); execFile('git', ['diff', '--no-color', '--stat', '--patch', '--', '.'], { cwd: folder, windowsHide: true, maxBuffer: 8 * 1024 * 1024, encoding: 'utf8', timeout: 20000 }, (e, o) => res(e ? '' : String(o || ''))); });
  }
  async function runEngine(id, p, t, text, pl, { abort }) {
    const E = engines.ENGINES[id]; if (!E) throw new Error('Motor desconocido: ' + id);
    emit({ type: 'engine-start', projectId: p.id, engine: id, name: E.name, model: pl.model.name, folder: p.folder });
    const t0 = Date.now(); let lines = 0;
    const prev = t.messages.slice(0, -1).filter((m) => m.role === 'assistant').slice(-1)[0];
    const task = text + (prev && /^(y |ahora|también|tambien|sigue|continúa|continua|arregla eso|hazlo)/i.test(text.trim()) ? '\n\nContexto de la tarea anterior: ' + String(prev.content || '').slice(0, 800) : '') +
      `\n\nAnswer and explain in ${LANG.LANGS[langOf()].en}. When done, summarize which files you changed and how you verified it.`;
    const r = await engines.runTask(id, { folder: p.folder, task, model: pl.model.name, signal: abort.signal, numCtx: +cfg().projEngineCtx || Math.max(8192, +cfg().ollamaCtx || 16384),
      onLine: (l) => { if (lines++ < 4000) emit({ type: 'engine-line', projectId: p.id, engine: id, kind: l.kind, text: String(l.text).slice(0, 2000) }); } });
    const files = changedSince(p.folder, t0);
    const diff = await gitDiff(p.folder);
    const content = `**${E.icon} ${E.name}** ${r.ok ? 'terminó' : (abort.signal.aborted ? 'se detuvo' : 'terminó con código ' + r.code)} en ${(r.ms / 1000).toFixed(0)} s con **${r.model}** (local).\n\n${r.summary}` +
      (files.length ? `\n\n**Archivos cambiados (${files.length}):**\n` + files.slice(0, 30).map((f) => '- `' + f + '`').join('\n') : '\n\n_No cambió archivos._');
    return { role: 'assistant', content, model: r.model, at: Date.now(), engine: { id, name: E.name, cmd: r.cmd, code: r.code, ok: r.ok, ms: r.ms, files, diff: diff.slice(0, 200000), log: r.output.slice(-60000) }, stats: { ms: r.ms } };
  }

  // Asistente de PC: herramientas reales sobre Windows (lectura libre; cambios con permiso)
  async function runPc(p, t, text, att, pl, { abort, web }) {
    const ws = createPcWorkspace({ lang: langOf(), confirm, python: ctx.pythonExe && ctx.pythonExe(), openPath: ctx.openPath, openExternal: ctx.openExternal,
      web: web ? createWeb({ signal: abort.signal }) : null, onEvent: (e) => emit({ ...e, projectId: p.id }),
      vision: (imgs, q) => vision.describe(imgs, q, { signal: abort.signal }), translateFile: ctx.translateFile, beforeShot: ctx.beforeShot, afterShot: ctx.afterShot, images: att.filter((a) => a.image).map((a) => a.image) });
    run.ws = ws;
    const history = t.messages.slice(0, -1).slice(-6).map((m) => ({ role: m.role, content: String(m.report ? m.report.summary : m.content).slice(0, 1500) }));
    const steps = [];
    const rep = await agent.runTask({ ws, task: text, lang: langOf(), model: pl.model.name, numCtx: pl.numCtx, numThread: pl.numThread, keepAlive: pl.keepAlive, maxSteps: /optimiz|arregl|solucion|haz que|hasta que|repara|no (abre|inicia|funciona)|lento|fps|instala|actualiza/i.test(text) ? 40 : 14, history, signal: abort.signal,
      isGaming: () => false, onEvent: (e) => { if (e.type === 'tool') steps.push({ name: e.name, args: e.args }); if (e.type === 'tool-result' && steps.length) steps[steps.length - 1].ok = e.ok; emit({ ...e, projectId: p.id }); } });
    const content = rep.summary || (rep.status === 'stopped' ? 'Detenido.' : 'No pude completar la consulta.');
    return { role: 'assistant', content, pc: { steps, ms: rep.ms, tps: rep.tps, status: rep.status }, model: pl.model.name, at: Date.now(), stats: { ms: rep.ms, tps: rep.tps, tokens: rep.evalTokens } };
  }

  async function runChat(p, t, text, att, pl, { think, web, abort, style }) {
    const budgetChars = Math.floor(pl.numCtx * 3.2 * 0.55);
    const kdocs = store.knowledgeDocs(p.id).filter((d) => d.text);
    const attDocs = att.filter((a) => a.text);
    // Internet: busca, abre las mejores páginas y las usa como fuentes (la IA sigue siendo local)
    let webSources = [], webCtx = '';
    if (web) {
      try {
        const w = createWeb({ signal: abort.signal, onEvent: (e) => emit({ ...e, projectId: p.id }) });
        const prevQ = t.messages.slice(0, -1).filter((m) => m.role === 'user').slice(-1).map((m) => m.content)[0] || '';
        const q = text.length < 25 && prevQ ? prevQ + ' ' + text : text;   // "¿y en 2024?" → usa el contexto anterior
        const per = Math.max(1500, Math.min(6000, Math.floor(budgetChars * 0.8 / 5)));
        const rs = await w.research(q, { pages: 4, maxChars: per });
        webSources = rs.sources;
        if (webSources.length) webCtx = 'Fuentes web (buscado: «' + rs.query + '» el ' + today() + '):\n\n' + webSources.map((x, i) => `[${i + 1}] ${x.title}\n${x.url}\n${x.snippetOnly ? '(solo resumen del buscador) ' : ''}${x.text}`).join('\n\n---\n\n');
        else emit({ type: 'note', projectId: p.id, text: 'No encontré fuentes en internet para esto.' });
      } catch (e) { emit({ type: 'note', projectId: p.id, text: 'No pude buscar en internet: ' + e.message }); }
    }
    const ctxParts = knowledge.select(attDocs.concat(kdocs), text, budgetChars);
    const extra = style === 'design' ? DESIGN_SYS : style === 'creative' ? CREATIVE_SYS : '';
    const sys = [{ role: 'system', content: CHAT_SYS + '\n' + LANG.instruction(langOf()) + '\nFecha y hora actuales del PC: ' + today() + '.' + extra + (web ? (webCtx ? GROUNDED_SYS : '\n\nSe intentó buscar en internet pero no hubo resultados: dilo y no inventes datos actuales.') : '') + (p.instructions ? '\n\nInstrucciones del proyecto "' + p.name + '": ' + p.instructions : '') }];
    if (webCtx) sys.push({ role: 'system', content: webCtx });
    if (ctxParts.length) sys.push({ role: 'system', content: 'Información de los archivos del proyecto y adjuntos:\n\n' + ctxParts.map((c) => `### ${c.doc}\n${c.text}`).join('\n\n') });
    const prev = t.messages.slice(0, -1).slice(-12).map((m) => ({ role: m.role, content: String(m.report ? m.report.summary : m.content).slice(0, 4000) }));
    const user = { role: 'user', content: text };
    const images = att.filter((a) => a.image).map((a) => a.image);
    let note = '';
    if (images.length) {
      if (pl.model.vision) user.images = images;
      else {
        // El modelo elegido no ve: otro modelo local con visión describe la imagen y se la pasa como contexto.
        emit({ type: 'note', projectId: p.id, text: '👁 Mirando la imagen con un modelo con visión…' });
        const d = await vision.describe(images, 'El usuario pregunta: «' + text + '». Describe la imagen con todo el detalle útil para responder.', { signal: abort.signal }).catch((e) => ({ ok: false, text: e.message }));
        if (d.ok) { sys.push({ role: 'system', content: `Descripción de la(s) imagen(es) adjunta(s), hecha por ${d.model} (tú no ves la imagen; usa solo esta descripción y no añadas detalles que no estén aquí):\n${d.text}` }); note = `\n\n_👁 Imagen analizada con ${d.model}._`; }
        else note = '\n\n(Nota de Kitsu: ' + d.text + ')';
      }
    }
    for (const a of att) if (a.error) note += `\n(No pude leer ${a.name}: ${a.error})`;
    const body = { model: pl.model.name, messages: [...sys, ...prev, user], keep_alive: pl.keepAlive, options: { temperature: webCtx ? 0.2 : style === 'creative' ? 0.9 : style === 'design' ? 0.7 : 0.5, num_ctx: (style === 'design' || webCtx) ? Math.max(pl.numCtx, 8192) : pl.numCtx, num_predict: style === 'design' ? 8192 : 4096, ...(pl.numThread ? { num_thread: pl.numThread } : {}) } };
    if (pl.model.thinking) body.think = /gpt-oss/.test(pl.model.name) ? (think ? 'medium' : 'low') : !!think;
    const t0 = Date.now();
    emit({ type: 'chat-start', projectId: p.id, model: pl.model.name, sources: [...new Set(ctxParts.map((c) => c.doc))] });
    const r = await agent.ollamaChat(body, { signal: abort.signal, onDelta: (d) => emit({ type: 'delta', projectId: p.id, text: d }), onThink: (d) => emit({ type: 'think', projectId: p.id, text: d }) });
    const st = r.stats || {};
    const content = String(r.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim() + note + (webSources.length ? '\n\n**Fuentes:**\n' + webSources.map((x, i) => `${i + 1}. [${String(x.title).replace(/[\[\]]/g, '')}](${x.url})`).join('\n') : '');
    return { role: 'assistant', content: content || '…', thinking: r.thinking || '', model: pl.model.name, at: Date.now(), stats: { ms: Date.now() - t0, tps: st.eval_duration ? st.eval_count / (st.eval_duration / 1e9) : 0, tokens: st.eval_count || 0, numCtx: pl.numCtx, sources: [...new Set(ctxParts.map((c) => c.doc))] } };
  }

  function stop() {
    if (run) {
      const r0 = run;
      try { r0.abort.abort(); } catch (e) {} if (r0.ws) r0.ws.cancel(); for (const [id, r] of pending) { r(false); pending.delete(id); }
      try { if (r0.translating && ctx.cancelTranslate) ctx.cancelTranslate(); } catch (e) {}
      emit({ type: 'stopping' });
      // Si algo no responde a tiempo, la interfaz se libera igual (Detener nunca se queda bloqueado)
      setTimeout(() => { if (run === r0) { r0.forcedEnd = true; run = null; emit({ type: 'run-end', projectId: r0.projectId, threadId: r0.threadId, message: { role: 'assistant', content: '■ Detenido por ti.', at: Date.now() } }); } }, 6000);
    }
    if (benchRun) { try { benchRun.abort(); } catch (e) {} }
    return true;
  }

  // ---------- Modelos ----------
  async function modelsInfo() {
    const up = await models.up();
    if (!up) return { up: false, installed: [], candidates: models.candidates([]), loaded: [], checks: toolChecks, bench: readJson(benchFile, null) };
    const inst = await models.installed();
    const info = hwCache;
    const withFit = (m) => ({ ...m, fit: info ? hw.fit(m.size || m.realSize, info) : null });
    return { up: true, version: await models.version(), installed: inst.map(withFit), candidates: models.candidates(inst).map((c) => ({ ...c, fit: info ? hw.fit(c.size, info) : null })), loaded: await models.loaded(), checks: toolChecks, bench: readJson(benchFile, null) };
  }
  async function toolCheck(name) {
    const r = await models.toolCheck(name, { keepAlive: (ctx.isGaming && ctx.isGaming()) ? 0 : '5m' });
    toolChecks[name] = r; try { fs.writeFileSync(checkFile, JSON.stringify(toolChecks, null, 1)); } catch (e) {}
    return r;
  }
  async function pull(name) {
    if (pullRun) throw new Error('Ya hay una descarga en curso.');
    const ac = new AbortController(); pullRun = ac;
    emit({ type: 'pull', name, status: 'iniciando', completed: 0, total: 0 });
    try { await models.pull(name, (pr) => emit({ type: 'pull', name, ...pr }), ac.signal); emit({ type: 'pull-done', name }); }
    catch (e) { emit({ type: 'pull-error', name, text: e.message }); }
    finally { pullRun = null; }
    return true;
  }
  async function runBench(names) {
    if (benchRun || run) throw new Error('Hay otra tarea en curso.');
    const inst = await models.installed();
    const list = inst.filter((m) => (names && names.length ? names.includes(m.name) : true) && !m.embedding);
    if (!list.length) throw new Error('No hay modelos instalados para probar.');
    const ac = new AbortController(); benchRun = ac;
    (async () => {
      try {
        const info = await hwInfo(true);
        emit({ type: 'bench-hw', info });
        for (const m of list) if (!toolChecks[m.name] && !ac.signal.aborted) { emit({ type: 'bench-check', model: m.name }); await toolCheck(m.name).catch(() => {}); }
        await bench.run({ models: list.map((m) => ({ name: m.name, size: m.size, ctx: m.ctx })), hwInfo: info, dataFile: benchFile, signal: ac.signal, nodeShim: ensureNodeShim(), numThread: parseInt(cfg().ollamaThreads, 10) || undefined, isGaming: () => ctx.isGaming && ctx.isGaming(), onEvent: emit });
      } catch (e) { emit({ type: 'bench-error', text: e.message }); }
      finally { benchRun = null; }
    })();
    return true;
  }

  // ---------- GitHub / Git ----------
  async function github(projectId, what, arg) {
    const p = store.get(projectId); if (!p || !p.folder) throw new Error('Proyecto sin carpeta');
    const ws = createWorkspace(p.folder, { confirm, nodeShim: ensureNodeShim() });
    const prof = ws.profile();
    const q = { quiet: true };
    if (what === 'status') {
      const st = { git: !!ws.gitExe, gh: !!ws.ghExe, repo: ws.isGit, branch: prof.branch, remote: '', auth: false, user: '', changes: '' };
      if (ws.isGit) { const r = await ws.git(['remote', 'get-url', 'origin'], q); st.remote = scrub((r.output || '').trim()); const s = await ws.git(['status', '--short'], q); st.changes = (s.output || '').trim(); }
      if (ws.ghExe) { const r = await ws.gh(['auth', 'status'], q); st.auth = r.exitCode === 0; st.user = ((r.output || '').match(/account\s+(\S+)|as\s+(\S+)/) || [])[1] || ''; st.authText = scrub((r.output || '').split('\n').slice(0, 4).join('\n')); }
      return st;
    }
    if (what === 'issues') { const r = await ws.gh(['issue', 'list', '--limit', '30', '--json', 'number,title,state,labels,url,updatedAt'], q); return r.exitCode === 0 ? JSON.parse(r.output || '[]') : { error: scrub(r.output || r.text) }; }
    if (what === 'prs') { const r = await ws.gh(['pr', 'list', '--limit', '30', '--json', 'number,title,state,headRefName,url,updatedAt'], q); return r.exitCode === 0 ? JSON.parse(r.output || '[]') : { error: scrub(r.output || r.text) }; }
    if (what === 'issue') { const r = await ws.gh(['issue', 'view', String(+arg), '--json', 'number,title,body,comments,url'], q); return r.exitCode === 0 ? JSON.parse(r.output) : { error: scrub(r.output || r.text) }; }
    if (what === 'diff') return (await ws.tools.git_diff({})).diff || '';
    if (what === 'branch') return ws.tools.git_branch({ name: arg });
    if (what === 'commit') return ws.tools.git_commit({ message: arg });
    if (what === 'push') return ws.tools.git_push({});
    if (what === 'pr') return ws.tools.gh_pr_create(arg || {});
    if (what === 'login') return ghLogin();
    throw new Error('Acción desconocida');
  }
  function openTerminal(folder, command, title) {
    if (process.platform === 'win32') spawn('cmd.exe', ['/c', 'start', `"${title}"`, 'cmd.exe', '/k', `cd /d "${folder}" && ${command}`], { detached: true, windowsHide: false, windowsVerbatimArguments: true, stdio: 'ignore' }).unref();
    else spawn('x-terminal-emulator', ['-e', `bash -lc 'cd "${folder}" && ${command}; exec bash'`], { detached: true, stdio: 'ignore' }).unref();
  }
  async function installTool(which_) {
    const ids = { git: 'Git.Git', gh: 'GitHub.cli', ollama: 'Ollama.Ollama', claude: '' };
    if (which_ === 'claude') { openTerminal(os.homedir(), 'npm install -g @anthropic-ai/claude-code', 'Instalar Claude Code'); return true; }
    const id = ids[which_]; if (!id) throw new Error('Herramienta desconocida');
    const ok = await confirm({ kind: 'install', title: 'Instalar ' + which_, detail: `winget install --id ${id} -e (se abre una ventana; Windows puede pedir permiso)` });
    if (!ok) return false;
    openTerminal(os.homedir(), `winget install --id ${id} -e --accept-package-agreements`, 'Instalando ' + which_);
    return true;
  }

  // ---------- Cuenta de GitHub (como un asistente conectado): sesión, repos, clonar, crear ----------
  function ghRun(args, { cwd, timeout = 60000 } = {}) {
    refreshPath();
    const gh = which('gh');
    if (!gh) return Promise.resolve({ code: -1, out: '', missing: true });
    return new Promise((res) => execFile(gh, args, { cwd: cwd || os.homedir(), windowsHide: true, timeout, maxBuffer: 32 * 1024 * 1024, encoding: 'utf8', env: { ...process.env, GH_PROMPT_DISABLED: '1', GIT_TERMINAL_PROMPT: '0', NO_COLOR: '1' } },
      (err, out, errOut) => res({ code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, out: String(out || ''), err: scrub(String(errOut || '')) })));
  }
  async function ghAccount() {
    refreshPath();
    const st = { gh: !!which('gh'), git: !!which('git'), auth: false, user: null };
    if (!st.gh) return st;
    const u = await ghRun(['api', 'user', '--jq', '{login: .login, name: .name, avatar: .avatar_url, url: .html_url, repos: (.public_repos + (.total_private_repos // 0))}'], { timeout: 20000 });
    if (u.code === 0) { try { st.user = JSON.parse(u.out); st.auth = true; } catch (e) {} }
    return st;
  }
  async function ghRepos({ query = '' } = {}) {
    const r = await ghRun(['api', '--paginate', 'user/repos?per_page=100&sort=updated&affiliation=owner,collaborator,organization_member', '--jq', '.[] | {name: .name, nameWithOwner: .full_name, description: .description, visibility: (if .private then "PRIVATE" else "PUBLIC" end), updatedAt: .pushed_at, url: .html_url, language: .language, isFork: .fork}']);
    if (r.code !== 0) throw new Error(r.missing ? 'GitHub CLI no está instalado.' : (r.err || 'No pude listar tus repositorios').split('\n')[0]);
    let list = r.out.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
    const projects = store.list();
    list = list.map((x) => ({ ...x, project: (projects.find((p) => p.repo === x.nameWithOwner) || {}).id || '' }));
    if (query) { const q = query.toLowerCase(); list = list.filter((x) => (x.nameWithOwner + ' ' + (x.description || '')).toLowerCase().includes(q)); }
    return list;
  }
  async function ghClone({ repo }) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo || '')) throw new Error('Repositorio no válido');
    const base = cfg().ghCloneDir || path.join(os.homedir(), 'Documents', 'GitHub');
    fs.mkdirSync(base, { recursive: true });
    let dest = path.join(base, repo.split('/')[1]);
    const existing = store.list().find((p) => p.repo === repo && p.folder && fs.existsSync(p.folder));
    if (existing) return existing;
    if (!fs.existsSync(dest)) {
      emit({ type: 'gh-progress', text: 'Clonando ' + repo + ' en ' + dest + '…' });
      const r = await ghRun(['repo', 'clone', repo, dest], { timeout: 900000 });
      if (r.code !== 0) throw new Error('No pude clonar: ' + (r.err || '').split('\n').slice(-2).join(' '));
    }
    const p = store.create({ name: repo.split('/')[1], folder: dest });
    return store.update(p.id, { repo });
  }
  async function ghCreateRepo({ id, name, isPrivate = true }) {
    const p = store.get(id); if (!p || !p.folder) throw new Error('El proyecto necesita una carpeta.');
    const nm = (name || path.basename(p.folder)).replace(/[^\w.-]+/g, '-');
    const ok = await confirm({ kind: 'remote', title: 'Crear repositorio en GitHub', detail: `${nm} (${isPrivate ? 'privado' : 'público'}) con el contenido de ${p.folder}` });
    if (!ok) return false;
    if (!fs.existsSync(path.join(p.folder, '.git'))) {
      const ws = createWorkspace(p.folder, {});
      await ws.execShell('git init -b main && git add -A && git commit -m "Primer commit"', 120, { quiet: true });
    }
    const r = await ghRun(['repo', 'create', nm, isPrivate ? '--private' : '--public', '--source', '.', '--push'], { cwd: p.folder, timeout: 600000 });
    if (r.code !== 0) throw new Error((r.err || 'No pude crear el repositorio').split('\n')[0]);
    const who = await ghAccount();
    store.update(p.id, { repo: (who.user ? who.user.login : '') + '/' + nm });
    return { ok: true, url: r.out.trim() };
  }
  // Inicio de sesión en GitHub dentro de Kitsu: muestra el código de un solo uso, lo copia, abre la página de GitHub
  // y detecta solo cuando autorizas. El token lo guarda GitHub CLI en el almacén seguro de Windows: nunca llega al modelo.
  let ghProc = null;
  function ghLogin() {
    refreshPath();
    const gh = which('gh');
    if (!gh) throw new Error('Instala primero GitHub CLI (botón Instalar gh).');
    if (ghProc) { const pr = ghProc; ghProc = null; killTree(pr); }
    const p = spawn(gh, ['auth', 'login', '--hostname', 'github.com', '--git-protocol', 'https', '--web', '--skip-ssh-key'], { windowsHide: true, env: { ...process.env, GH_PROMPT_DISABLED: '', NO_COLOR: '1', GH_NO_UPDATE_NOTIFIER: '1', BROWSER: 'none' } });
    ghProc = p;
    let buf = '', sent = false;
    const onData = (d) => {
      buf += d.toString();
      const m = /one-time code[^A-Z0-9]*([A-Z0-9]{4}-[A-Z0-9]{4})/i.exec(buf);   // «code: XXXX-XXXX» o «code (XXXX-XXXX) copied»
      if (m && !sent) {
        sent = true;
        emit({ type: 'gh-login', state: 'code', code: m[1].toUpperCase(), url: 'https://github.com/login/device' });
        try { require('electron').clipboard.writeText(m[1].toUpperCase()); } catch (e) {}
        try { p.stdin.write('\n'); } catch (e) {}                  // «Press Enter to open github.com…»
        if (ctx.openExternal && !process.env.KITSU_SMOKE) ctx.openExternal('https://github.com/login/device');
      }
    };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('close', async (code) => {
      if (ghProc === p) ghProc = null;
      const a = await ghAccount().catch(() => ({ auth: false }));
      if (a.auth) {
        await new Promise((r) => execFile(gh, ['auth', 'setup-git'], { windowsHide: true }, () => r()));
        emit({ type: 'gh-login', state: 'done', user: (a.user && a.user.login) || '' });
      } else emit({ type: 'gh-login', state: 'error', text: code === null ? 'Cancelado' : (buf.split(/\r?\n/).filter((l) => /error|failed|denied|expired/i.test(l)).pop() || 'No se completó el inicio de sesión. Vuelve a intentarlo.') });
    });
    p.on('error', (e) => emit({ type: 'gh-login', state: 'error', text: e.message }));
    setTimeout(() => { if (ghProc === p && !sent) emit({ type: 'gh-login', state: 'error', text: 'GitHub CLI no mostró el código: ' + buf.slice(-200) }); }, 20000);
    setTimeout(() => { if (ghProc === p) killTree(p); }, 15 * 60 * 1000);   // el código caduca a los 15 min
    return true;
  }
  const killTree = (pr) => { try { if (process.platform === 'win32') require('child_process').spawnSync('taskkill', ['/PID', String(pr.pid), '/T', '/F'], { windowsHide: true }); else pr.kill(); } catch (e) {} };
  function ghLoginCancel() { if (ghProc) { const pr = ghProc; ghProc = null; killTree(pr); } return true; }
  async function saveDesign({ html, name }) {
    const f = ctx.saveFile ? await ctx.saveFile((name || 'diseño-kitsu') + '.html') : '';
    if (!f) return '';
    fs.writeFileSync(f, String(html || ''), 'utf8');
    return f;
  }

  // ---------- Claude Code con un modelo local (opcional) ----------
  function claudeCodeInfo() { return { installed: !!which('claude'), ollama: true }; }
  async function launchClaudeCode(projectId, model) {
    const p = store.get(projectId); if (!p || !p.folder) throw new Error('Elige primero la carpeta del proyecto.');
    if (!which('claude')) throw new Error('Claude Code no está instalado. Puedes instalarlo desde aquí (necesita Node.js) o seguir con Kitsu Agente, que funciona solo.');
    const label = `Claude Code · ${model} · local`;
    const env = 'set "ANTHROPIC_BASE_URL=http://127.0.0.1:11434" && set "ANTHROPIC_AUTH_TOKEN=ollama" && set "ANTHROPIC_API_KEY=" && set "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1"';
    if (process.platform === 'win32') openTerminal(p.folder, `title ${label} && echo ${label} && ${env} && claude --model ${model}`, label);
    else openTerminal(p.folder, `ANTHROPIC_BASE_URL=http://127.0.0.1:11434 ANTHROPIC_AUTH_TOKEN=ollama ANTHROPIC_API_KEY= claude --model ${model}`, label);
    return { label, client: 'Claude Code', model, where: 'local · 127.0.0.1:11434' };
  }

  // ---------- Automatizaciones por proyecto ----------
  let lastMinute = '';
  const timer = setInterval(() => {
    const now = new Date(); const hm = now.toTimeString().slice(0, 5); const key = now.toDateString() + hm;
    if (key === lastMinute) return; lastMinute = key;
    for (const p of store.list()) for (const a of p.automations || []) {
      if (!a.enabled || a.time !== hm) continue;
      if (a.days && a.days.length && !a.days.includes(now.getDay())) continue;
      if (a.lastRun && Date.now() - a.lastRun < 60000) continue;
      if (run) { if (ctx.notify) ctx.notify('Kitsu', 'Automatización "' + a.name + '" pospuesta: hay otra tarea en curso.'); continue; }
      if (ctx.isGaming && ctx.isGaming()) continue;
      a.lastRun = Date.now(); store.update(p.id, { automations: p.automations });
      send({ projectId: p.id, text: a.prompt, mode: a.mode || 'agent', unattended: true }).catch((e) => ctx.notify && ctx.notify('Kitsu', e.message));
    }
  }, 20000);
  if (timer.unref) timer.unref();

  // ---------- Fachada para la ventana (un solo canal IPC) ----------
  const api = {
    init: async () => ({ projects: store.list(), settings: settings(), ollama: await models.up(), claude: claudeCodeInfo(), running: run ? { projectId: run.projectId, threadId: run.threadId } : null, platform: process.platform }),
    projects: () => store.list(),
    createProject: (o) => store.create(o || {}),
    updateProject: ({ id, patch }) => store.update(id, patch || {}),
    deleteProject: ({ id }) => { store.remove(id); return true; },
    pickFolder: () => ctx.pickFolder(),
    pickFiles: () => ctx.pickFiles(),
    profile: ({ id }) => { const p = store.get(id); if (!p || !p.folder) return null; const ws = createWorkspace(p.folder, {}); return { ...ws.profile(), tree: ws.tree(400) }; },
    threads: ({ id }) => store.threads(id),
    thread: ({ id, threadId }) => store.thread(id, threadId),
    newThread: ({ id, mode }) => store.newThread(id, { mode }),
    deleteThread: ({ id, threadId }) => { store.deleteThread(id, threadId); return true; },
    send, stop,
    confirmAnswer: ({ id, ok }) => { const r = pending.get(id); if (r) { pending.delete(id); r(!!ok); } return true; },
    ignoreGaming: () => { if (run) run.ignoreGaming = true; return true; },
    models: modelsInfo, toolCheck: ({ name }) => toolCheck(name), pull: ({ name }) => { pull(name); return true; }, cancelPull: () => { if (pullRun) pullRun.abort(); return true; },
    removeModel: async ({ name }) => { const ok = await confirm({ kind: 'delete', title: 'Borrar modelo de Ollama', detail: name + ' (se puede volver a descargar)' }); return ok ? models.remove(name) : false; },
    hardware: ({ force } = {}) => hwInfo(!!force),
    // Estado en vivo para la tarjeta de hardware: uso de la GPU y dónde está cargada la IA
    freeMemory: (o) => (ctx.freeMemory ? ctx.freeMemory(o || {}) : null),
    openStorage: ({ tab } = {}) => { if (ctx.openStorage) ctx.openStorage(tab); return true; },
    gpuLive: async () => {
      const [g, l] = await Promise.all([hw.nvidiaSmi().catch(() => []), models.loaded().catch(() => [])]);
      const m = l[0];
      return { gpu: g[0] || null, model: m ? { name: m.name, gpuPct: m.size ? Math.round((m.vram / m.size) * 100) : 0, size: m.size } : null, ctx: +cfg().ollamaCtx || 0 };
    },
    bench: ({ names } = {}) => runBench(names), benchResult: () => readJson(benchFile, null),
    knowledge: ({ id }) => store.knowledge(id),
    addKnowledge: async ({ id, paths }) => { const out = []; for (const f of paths || []) { const d = await knowledge.extract(f, { python: ctx.pythonExe && ctx.pythonExe() }); store.addKnowledge(id, d); out.push({ name: d.name, error: d.error || '', chars: (d.text || '').length }); } return out; },
    removeKnowledge: ({ id, kid }) => { store.removeKnowledge(id, kid); return true; },
    github: ({ id, what, arg }) => github(id, what, arg),
    // Elegir carpeta para el agente: reutiliza el proyecto de esa carpeta o crea uno; con repo de GitHub, lo clona
    useFolder: async ({ folder, repo }) => {
      if (repo) return ghClone({ repo });
      if (!folder || !fs.existsSync(folder) || !fs.statSync(folder).isDirectory()) throw new Error('Esa carpeta no existe');
      const abs = path.resolve(folder);
      const ex = store.list().find((q) => q.folder && path.resolve(q.folder).toLowerCase() === abs.toLowerCase());
      if (ex) return ex;
      return store.create({ name: path.basename(abs) || abs, folder: abs });
    },
    findFolders: ({ text }) => finder.findFolders(text, { projects: store.list() }),
    ghAccount: () => ghAccount(), ghRepos: (a) => ghRepos(a), ghClone: (a) => ghClone(a), ghCreateRepo: (a) => ghCreateRepo(a), ghLogin: () => ghLogin(), ghLoginCancel: () => ghLoginCancel(),
    saveDesign: (a) => saveDesign(a),
    ensureDefault: () => { let p = store.list().find((x) => x.isDefault); if (!p) { p = store.create({ name: 'Chat rápido' }); p = store.update(p.id, { isDefault: true }); } return p; },
    installTool: ({ which: w }) => installTool(w),
    engines: () => engines.detect(),
    // Pegar / soltar: imágenes en memoria (capturas, imágenes copiadas del navegador) → archivo real en Imágenes\Kitsu\Pegadas
    saveTemp: ({ name, b64 }) => {
      const buf = Buffer.from(String(b64 || ''), 'base64'); if (!buf.length) throw new Error('Imagen vacía'); if (buf.length > 60 * 1024 * 1024) throw new Error('Archivo demasiado grande (máx. 60 MB)');
      const dir = path.join(os.homedir(), 'Pictures', 'Kitsu', 'Pegadas'); fs.mkdirSync(dir, { recursive: true });
      const safe = String(name || 'imagen.png').replace(/[\\/:*?"<>|]+/g, '_').slice(-80);
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const f = path.join(dir, /^(image|imagen|blob)(\.\w+)?$/i.test(safe) || !/\.\w{2,5}$/.test(safe) ? `Pegada ${stamp}${(/\.\w{2,5}$/.exec(safe) || ['.png'])[0]}` : safe);
      fs.writeFileSync(f, buf); return f;
    },
    pasteClipboard: () => (ctx.readClipboard ? ctx.readClipboard() : { files: [] }),
    downloadImage: async ({ url }) => {
      if (!/^https?:\/\//i.test(url || '')) throw new Error('Enlace no válido');
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': 'Mozilla/5.0 Kitsu' } });
      const type = r.headers.get('content-type') || ''; if (!r.ok || !/^image\//.test(type)) throw new Error('El enlace no es una imagen');
      const buf = Buffer.from(await r.arrayBuffer()); if (buf.length > 40 * 1024 * 1024) throw new Error('Imagen demasiado grande');
      const ext = '.' + (type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '').slice(0, 5);
      const base = decodeURIComponent((new URL(url).pathname.split('/').pop() || 'imagen')).replace(/\.\w+$/, '').replace(/[^\w\- ]+/g, '_').slice(0, 60) || 'imagen';
      return api.saveTemp({ name: base + ext, b64: buf.toString('base64') });
    },
    thumb: ({ file }) => { try { const f = String(file || ''); if (!/\.(png|jpe?g|webp|gif|bmp)$/i.test(f)) return ''; const st = fs.statSync(f); if (st.size > 12 * 1024 * 1024) return ''; return 'data:image/' + path.extname(f).slice(1).toLowerCase().replace('jpg', 'jpeg') + ';base64,' + fs.readFileSync(f).toString('base64'); } catch (e) { return ''; } },
    openLocal: ({ file, reveal }) => { const f = path.resolve(String(file || '')); if (!produced.has(f) && !/ \[[A-Z]{2}\]( \(\d+\))?\.\w+$/.test(f)) throw new Error('Archivo no permitido'); if (reveal && ctx.showItem) ctx.showItem(f); else ctx.openPath(f); return true; },
    engineInstall: async ({ id }) => {
      const E = engines.ENGINES[id]; if (!E || id === 'kitsu') throw new Error('Motor desconocido');
      const cmd = engines.installCommand(id);
      const ok = await confirm({ kind: 'install', title: 'Instalar ' + E.name, detail: cmd + '\n\nSe abre una ventana para que veas el progreso. Es gratis y de código abierto; usará tus modelos de Ollama.' });
      if (!ok) return false;
      openTerminal(os.homedir(), cmd + (id === 'opencode' ? '' : ''), 'Instalando ' + E.name);
      return true;
    },
    engineOpen: async ({ id, projectId, model }) => {
      const p = store.get(projectId); if (!p || !p.folder) throw new Error('Elige primero la carpeta del proyecto.');
      let m = model && model !== 'auto' ? model : '';
      if (!m) { const inst = await models.installed().catch(() => []); m = router.chooseModel({ route: 'agent', kind: 'code' }, inst, {}).model || cfg().ollamaModel; }
      return engines.openInteractive(id, p.folder, m, openTerminal);
    },
    claudeCode: ({ id, model }) => launchClaudeCode(id, model),
    openExternal: ({ url }) => { if (/^https?:\/\//i.test(url || '') && ctx.openExternal) ctx.openExternal(url); return true; },
    openFolder: ({ id }) => { const p = store.get(id); if (p && p.folder) ctx.openPath(p.folder); return true; },
    openFile: ({ id, file }) => { const p = store.get(id); if (p && p.folder) { const abs = path.resolve(p.folder, file); if (abs.startsWith(path.resolve(p.folder))) ctx.openPath(abs); } return true; },
    setSettings: (patch) => { const allowed = ['projModel', 'projReviewer', 'projThink', 'projMaxSteps', 'projCtx', 'projAlternate', 'projWeb', 'projEngine', 'lang', 'foxClick']; const o = {}; for (const k of allowed) if (k in (patch || {})) o[k] = patch[k]; ctx.setConfig(o); return settings(); },
    unloadAll: async () => { for (const m of await models.loaded()) await agent.unloadModel(m.name); return true; }
  };
  function settings() { const c = cfg(); return { projModel: c.projModel || '', projReviewer: c.projReviewer || '', projThink: !!c.projThink, projMaxSteps: c.projMaxSteps || 40, projCtx: c.projCtx || 'auto', projAlternate: c.projAlternate || 'auto', projWeb: c.projWeb !== false, projEngine: c.projEngine || 'kitsu', foxClick: c.foxClick || 'chat', lang: c.lang || '', langEff: c.lang || c.langEff || 'es', langs: LANG.LANGS }; }

  async function call(method, args) {
    const fn = api[method];
    if (!fn) throw new Error('Método no permitido: ' + method);
    return fn(args || {});
  }

  // Modo gaming / cierre: liberar la memoria del modelo del agente
  async function freeMemory() { try { if (run) await agent.unloadModel(run.model); } catch (e) {} }

  return { call, stop, freeMemory, busy: () => !!run || !!benchRun, store, dispose: () => clearInterval(timer) };
};
