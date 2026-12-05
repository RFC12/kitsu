// Agente de programación de Kitsu: un bucle sobre Ollama local que llama herramientas reales,
// recibe su salida y sigue hasta terminar (inspirado en el flujo de Codebuff/Freebuff, Apache-2.0,
// pero escrito desde cero para modelos locales pequeños y sin ningún servicio alojado).
'use strict';
// Quita restos del protocolo que algunos modelos pegan en el resumen ("Finish.summary:", "Finish.verification: …").
function cleanSummary(t) {
  let s = String(t || '').trim();
  s = s.replace(/^\s*(finish\.)?summary\s*:?\s*\n?/i, '');
  // Si el modelo envolvió la respuesta en ```markdown … ```, desenvuélvela
  s = s.replace(/```(?:markdown|md)?\s*\n([\s\S]*?)\n```/gi, (m, body) => (/^\s*(#|-|\*|\||\w)/.test(body) && !/^\s*(const|let|function|import|def |class |\$|PS )/m.test(body) ? body : m));
  s = s.replace(/^\s*```\s*$/gm, '');
  // Quita secciones de "verificación" que algunos modelos pegan al final
  s = s.replace(/\n+\s*(#{1,4}\s*|\*\*)?(finish\.)?verifica(ci|ti)(on|ón)(\*\*)?\s*:?[^\n]*(\n(?!#{1,3}\s)[\s\S]*?)?(?=\n#{1,3}\s|$)/gi, '\n');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}
const { scrub, clip } = require('./workspace');

const OLLAMA = process.env.KITSU_OLLAMA_URL || 'http://127.0.0.1:11434';

// ---------- Definición de herramientas (esquema JSON que entiende Ollama) ----------
const S = (props, req) => ({ type: 'object', properties: props, required: req || [] });
const str = (d) => ({ type: 'string', description: d });
const int = (d) => ({ type: 'integer', description: d });
const bool = (d) => ({ type: 'boolean', description: d });
const TOOL_DEFS = {
  list_dir: ['List files and folders (respects .gitignore).', S({ path: str('Folder relative to the project root. Default "."'), depth: int('Depth 1-6, default 2') })],
  find_files: ['Find files by name or glob pattern, e.g. "*.test.js", "src/**/cart*", "config".', S({ pattern: str('Glob or substring') }, ['pattern'])],
  search_code: ['Search text in the project files (like grep). Returns file:line: text.', S({ query: str('Text or regex to find'), regex: bool('Treat query as a regular expression'), glob: str('Optional glob to limit files, e.g. "*.py"') }, ['query'])],
  read_file: ['Read a file (or a range of lines). Lines come numbered; do NOT copy the numbers into edits.', S({ path: str('File path relative to root'), start_line: int('First line (1-based)'), end_line: int('Last line') }, ['path'])],
  str_replace: ['Edit a file replacing an exact snippet. old_string must match the file exactly and be unique (add surrounding lines if needed).', S({ path: str('File path'), old_string: str('Exact current text'), new_string: str('Replacement text'), replace_all: bool('Replace every occurrence') }, ['path', 'old_string', 'new_string'])],
  write_file: ['Create a new file or fully rewrite a file with the given content.', S({ path: str('File path'), content: str('Full file content') }, ['path', 'content'])],
  apply_patch: ['Apply a unified diff (--- a/file, +++ b/file, @@ hunks). Useful for several edits at once.', S({ patch: str('Unified diff text') }, ['patch'])],
  delete_file: ['Delete a file (the user will be asked to confirm).', S({ path: str('File path') }, ['path'])],
  run_command: ['Run a shell command in the project folder (Windows cmd / bash) and get the real output and exit code. Use it for tests, builds, linters, scripts, git, etc.', S({ command: str('Command line, e.g. "npm test"'), timeout_seconds: int('Default 180') }, ['command'])],
  git_diff: ['Show the current changes (git diff, or the changes made in this task if there is no Git).', S({ path: str('Optional file') })],
  git_status: ['Show git status and branch.', S({})],
  git_branch: ['Create and switch to a new git branch.', S({ name: str('Branch name') }, ['name'])],
  git_commit: ['Stage and commit changes.', S({ message: str('Commit message'), files: { type: 'array', items: { type: 'string' }, description: 'Files to stage (default: all)' } }, ['message'])],
  git_push: ['Push the current branch to GitHub (asks the user).', S({ remote: str('Default origin'), branch: str('Default current') })],
  gh_issues: ['List GitHub issues of this repo.', S({ state: str('open|closed|all'), limit: int('Max') })],
  gh_issue_view: ['View a GitHub issue with comments.', S({ number: int('Issue number') }, ['number'])],
  gh_prs: ['List pull requests.', S({ state: str('open|closed|merged|all'), limit: int('Max') })],
  gh_pr_view: ['View a pull request.', S({ number: int('PR number') }, ['number'])],
  gh_pr_create: ['Open a pull request for the current branch (asks the user).', S({ title: str('Title'), body: str('Description'), base: str('Base branch'), draft: bool('Draft PR') }, ['title'])],
  verified_search: ['Search verified databases: Stack Overflow (accepted answers) for programming errors, OpenAlex/Crossref/PubMed/arXiv for scientific facts. Returns sources with DOI, year, citations and abstract. Prefer it over web_search for errors and facts.', S({ query: str('Search query (English works best)') }, ['query'])],
  web_search: ['Search the internet (guides, docs, error messages, how to install a tool). Returns titles, URLs and snippets.', S({ query: str('Search query'), max_results: int('Default 8') }, ['query'])],
  fetch_url: ['Open a web page / docs / README / raw file and return its text.', S({ url: str('http(s) URL'), max_chars: int('Default 12000') }, ['url'])],
  finish: ['Call this when the task is complete (or impossible). Give the user a short summary in their language and how you verified it.', S({ summary: str('What you did / found (in the user\'s language)'), verification: str('Exact command(s) you ran to verify and their exit codes, or why not verified') }, ['summary'])]
};
function toolList(ws) {
  if (ws.defs) return Object.keys(ws.defs).concat('finish').map((n) => { const d = ws.defs[n] || TOOL_DEFS.finish; return { type: 'function', function: { name: n, description: d[0], parameters: d[1] } }; });
  const names = Object.keys(TOOL_DEFS).filter((n) => {
    if (/^git_(branch|commit|push)$/.test(n) || n === 'git_status') return ws.isGit;
    if (/^gh_/.test(n)) return ws.isGit && !!ws.ghExe;
    if (n === 'web_search' || n === 'fetch_url' || n === 'verified_search') return !!ws.tools[n];
    return true;
  });
  return names.map((n) => ({ type: 'function', function: { name: n, description: TOOL_DEFS[n][0], parameters: TOOL_DEFS[n][1] } }));
}

function systemPrompt(ws, prof, mode) {
  if (ws.systemPrompt) return ws.systemPrompt(mode) + (mode === 'json' ? jsonProtocol(ws) : '');
  const isWin = process.platform === 'win32';
  const tools = toolList(ws).map((t) => t.function.name);
  const scripts = Object.entries(prof.scripts || {}).slice(0, 15).map(([k, v]) => `  ${k}: ${v}`).join('\n');
  let s = `You are Kitsu Dev, an autonomous software engineer running 100% locally on the user's PC through Ollama. You work inside ONE project folder and you can really read, edit, and run things there using tools. Every tool returns its REAL result.

PROJECT
- Root: ${prof.root}
- OS shell: ${isWin ? 'Windows cmd.exe (use Windows syntax; "&&" works)' : 'bash'}
- Type: ${prof.kinds.join(', ') || 'unknown'}${prof.git ? ` · Git branch: ${prof.branch}` : ' · no Git'}
- Test command guess: ${prof.testCmd || '(none detected; inspect the project)'}
${scripts ? '- package.json scripts:\n' + scripts + '\n' : ''}- Files (${prof.files}):
${ws.tree(120)}

HOW TO WORK
1. Understand first: use search_code / find_files and read_file on the relevant code. Do not guess file contents.
2. Make the smallest correct change. Prefer str_replace with text copied EXACTLY from read_file (without the line numbers). Use write_file for new files.
3. Do NOT edit tests to make them pass unless the user explicitly asks; fix the code under test.
4. After editing, ALWAYS run the relevant test/build with run_command and read the real output. If it fails, fix and run again.
5. Never claim success without running the verification. Report real exit codes.
6. If the user denies a command, do not repeat it; find another way or explain.
6b. If you lack knowledge (unknown error, library, tool, install steps) and web tools are available, use web_search then fetch_url to read the docs, and install what the project needs with run_command (npm/pip/etc. inside the project are routine; global installs ask the user).
7. When done call finish(summary, verification). Write the summary for the user in their language (Spanish unless told otherwise).
Available tools: ${tools.join(', ')}.`;
  if (mode === 'json') s += jsonProtocol(ws);
  return s;
}

function jsonProtocol(ws) {
  return `

TOOL PROTOCOL (your model has no native tool calling): reply with ONE JSON object and nothing else:
{"tool": "<tool name>", "args": { ... }}
Examples:
{"tool":"search_code","args":{"query":"function applyDiscount"}}
{"tool":"read_file","args":{"path":"src/cart.js","start_line":1,"end_line":80}}
{"tool":"str_replace","args":{"path":"src/cart.js","old_string":"return a - b;","new_string":"return a + b;"}}
{"tool":"run_command","args":{"command":"npm test"}}
{"tool":"finish","args":{"summary":"...","verification":"npm test → código 0"}}
Tool schemas:
` + toolList(ws).map((t) => `- ${t.function.name}(${Object.keys(t.function.parameters.properties).join(', ')}): ${t.function.description}`).join('\n');
}

// ---------- Cliente de Ollama con streaming y cancelación ----------
async function ollamaChat(body, { signal, onDelta, onThink } = {}) {
  const res = await fetch(OLLAMA + '/api/chat', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, stream: true }), signal });
  if (!res.ok) { const t = await res.text().catch(() => ''); const e = new Error('Ollama HTTP ' + res.status + ': ' + t.slice(0, 300)); e.status = res.status; e.body = t; throw e; }
  const reader = res.body.getReader(); const dec = new TextDecoder();
  let buf = '', content = '', thinking = '', toolCalls = [], last = null;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line) continue;
      let j; try { j = JSON.parse(line); } catch (e) { continue; }
      if (j.error) { const e = new Error(String(j.error)); e.body = j.error; throw e; }
      const m = j.message || {};
      if (m.content) { content += m.content; onDelta && onDelta(m.content); }
      if (m.thinking) { thinking += m.thinking; onThink && onThink(m.thinking); }
      if (Array.isArray(m.tool_calls) && m.tool_calls.length) toolCalls = toolCalls.concat(m.tool_calls);
      if (j.done) last = j;
    }
  }
  return { content, thinking, toolCalls, stats: last || {} };
}

// ---------- Lectura tolerante de llamadas escritas como texto ----------
function extractJsonObjects(text) {
  const out = []; const s = String(text || '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '{') continue;
    let depth = 0, inStr = false, esc = false;
    for (let j = i; j < s.length; j++) {
      const c = s[j];
      if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
      if (c === '"') inStr = true; else if (c === '{') depth++; else if (c === '}') { depth--; if (depth === 0) { try { out.push(JSON.parse(s.slice(i, j + 1))); i = j; } catch (e) {} break; } }
    }
  }
  return out;
}
function normalizeCall(o) {
  if (!o || typeof o !== 'object') return null;
  if (o.function && o.function.name) return { name: o.function.name, args: o.function.arguments };
  const name = o.tool || o.name || o.tool_name || o.action;
  if (!name || typeof name !== 'string') return null;
  return { name, args: o.args || o.arguments || o.parameters || o.input || {} };
}
function parseTextCalls(content, names) {
  const clean = String(content || '').replace(/<think>[\s\S]*?<\/think>/g, '');
  return extractJsonObjects(clean).map(normalizeCall).filter((c) => c && (names ? names.includes(c.name) : TOOL_DEFS[c.name])).slice(0, 3);
}
function parseArgs(a) {
  if (a && typeof a === 'object') return a;
  if (typeof a === 'string') { try { return JSON.parse(a); } catch (e) { const o = extractJsonObjects(a)[0]; if (o) return o; } }
  return {};
}

const estTokens = (msgs) => Math.ceil(msgs.reduce((n, m) => n + String(m.content || '').length + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0), 0) / 3.3);

// Recorta salidas antiguas de herramientas para que la conversación quepa en el contexto del modelo.
function compact(messages, budget) {
  if (estTokens(messages) <= budget) return false;
  let changed = false;
  for (let i = 2; i < messages.length - 6 && estTokens(messages) > budget; i++) {
    const m = messages[i];
    if ((m.role === 'tool' || m.kitsuTool) && m.content.length > 400) { m.content = m.content.slice(0, 260) + '\n… [resultado antiguo recortado para ahorrar memoria; vuelve a pedirlo si lo necesitas]'; changed = true; }
  }
  for (let i = 2; i < messages.length - 4 && estTokens(messages) > budget; i++) {
    const m = messages[i];
    if (m.role === 'assistant' && m.content && m.content.length > 600) { m.content = m.content.slice(0, 300) + ' …'; changed = true; }
  }
  return changed;
}

/**
 * Ejecuta una tarea.
 * opts: { ws, task, model, reviewer, numCtx, keepAlive, numThread, think, maxSteps, toolMode ('auto'|'native'|'json'),
 *         onEvent(ev), isGaming(), lowMemory, history (mensajes previos de esta sesión), signal }
 */
async function runTask(opts) {
  const { ws, task, model } = opts;
  const emit = (ev) => { try { opts.onEvent && opts.onEvent(ev); } catch (e) {} };
  const prof = ws.profile();
  let mode = opts.toolMode === 'json' ? 'json' : 'native';
  const abort = new AbortController();
  const outer = opts.signal;
  if (outer) outer.addEventListener('abort', () => abort.abort(), { once: true });
  const stopped = () => abort.signal.aborted;
  const t0 = Date.now();
  const metrics = { steps: 0, toolCalls: 0, validCalls: 0, invalidCalls: 0, evalTokens: 0, evalNs: 0, promptTokens: 0, modelMs: 0, commands: [], edits: 0, ranAfterEdit: false, mode };
  const maxSteps = Math.max(4, Math.min(120, opts.maxSteps || 40));
  const budget = Math.floor((opts.numCtx || 8192) * 0.72);
  const thinkVal = () => {
    if (/gpt-oss/i.test(model)) return opts.think ? 'medium' : 'low';
    if (opts.thinkCapable === false || (opts.think && /-instruct/i.test(model))) return opts.think ? undefined : false;   // las variantes instruct no razonan
    return !!opts.think;
  };

  let messages = [{ role: 'system', content: systemPrompt(ws, prof, mode) + (opts.lang ? '\n\n' + require('../lang').instruction(opts.lang) : '') }];
  if (Array.isArray(opts.history) && opts.history.length) messages.push(...opts.history.slice(-6));
  messages.push({ role: 'user', content: task });
  emit({ type: 'start', model, mode, root: prof.root, task });

  let finished = null, nudges = 0, lastSig = '', sameCount = 0, lastEditStep = -1;
  const sigs = new Map();
  for (let step = 0; step < maxSteps && !stopped(); step++) {
    // Modo gaming: el agente espera (no pisa tu juego) salvo que digas "continuar igualmente".
    if (opts.isGaming && opts.isGaming()) {
      emit({ type: 'paused', reason: 'gaming' });
      while (opts.isGaming() && !stopped()) await new Promise((r) => setTimeout(r, 1500));
      if (stopped()) break;
      emit({ type: 'resumed' });
    }
    metrics.steps = step + 1;
    if (compact(messages, budget)) emit({ type: 'note', text: 'Recorté resultados antiguos para que la tarea quepa en la memoria del modelo.' });
    const body = {
      model, messages: messages.map(({ kitsuTool, ...m }) => m),
      keep_alive: opts.keepAlive != null ? opts.keepAlive : '10m',
      options: { temperature: 0.15, num_ctx: opts.numCtx || 8192, num_predict: opts.numPredict || 2048, ...(opts.numThread ? { num_thread: opts.numThread } : {}) }
    };
    if (thinkVal() !== undefined) body.think = thinkVal();
    if (mode === 'native') body.tools = toolList(ws); else body.format = 'json';
    emit({ type: 'thinking', step });
    let resp;
    const tm = Date.now();
    try {
      resp = await ollamaChat(body, { signal: abort.signal, onDelta: (d) => emit({ type: 'delta', text: d }), onThink: (d) => emit({ type: 'think', text: d }) });
    } catch (e) {
      if (stopped()) break;
      const msg = String(e.body || e.message || e);
      if (mode === 'native' && /does not support tools|tools.*not supported/i.test(msg)) {
        mode = 'json'; metrics.mode = 'json'; messages[0].content = systemPrompt(ws, prof, 'json');
        emit({ type: 'note', text: 'Este modelo no tiene herramientas nativas: cambio al protocolo JSON de Kitsu.' }); step--; continue;
      }
      if (/does not support thinking/i.test(msg) && body.think !== undefined) { opts.thinkCapable = false; step--; continue; }
      if (/memory|out of memory|requires more system memory|CUDA error/i.test(msg) && (opts.numCtx || 8192) > 2048) {
        opts.numCtx = Math.max(2048, Math.floor((opts.numCtx || 8192) / 2));
        emit({ type: 'note', text: 'Falta memoria: reduzco el contexto a ' + opts.numCtx + ' tokens y reintento.' }); step--; continue;
      }
      emit({ type: 'error', text: 'Ollama: ' + msg.slice(0, 400) });
      return finalize('error', msg);
    }
    metrics.modelMs += Date.now() - tm;
    const st = resp.stats || {};
    metrics.evalTokens += st.eval_count || 0; metrics.evalNs += st.eval_duration || 0; metrics.promptTokens = st.prompt_eval_count || metrics.promptTokens;
    emit({ type: 'stats', tps: st.eval_duration ? (st.eval_count / (st.eval_duration / 1e9)) : 0, evalTokens: st.eval_count || 0, promptTokens: st.prompt_eval_count || 0 });

    let calls = (resp.toolCalls || []).map((c) => ({ name: c.function && c.function.name, args: parseArgs(c.function && c.function.arguments), native: true }));
    if (!calls.length) calls = parseTextCalls(resp.content, toolList(ws).map((t) => t.function.name)).map((c) => ({ name: c.name, args: parseArgs(c.args), native: false }));
    const assistantMsg = { role: 'assistant', content: resp.content || '' };
    if (resp.toolCalls && resp.toolCalls.length) assistantMsg.tool_calls = resp.toolCalls;
    messages.push(assistantMsg);
    emit({ type: 'assistant', text: resp.content || '', thinking: resp.thinking || '', calls: calls.map((c) => c.name) });

    if (!calls.length) {
      const text = String(resp.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim();
      const nothingDone = metrics.edits === 0 && metrics.commands.length === 0;
      if (nudges >= 1 || (nothingDone && step > 0 && /\?\s*$/.test(text))) { finished = { summary: text || 'Terminé.', verification: '' }; break; }
      nudges++;
      messages.push({ role: 'user', content: mode === 'json'
        ? 'Responde SOLO con un objeto JSON {"tool": ..., "args": {...}}. Si ya terminaste, usa {"tool":"finish","args":{"summary":"...","verification":"..."}}.'
        : 'Continúa usando las herramientas. Si ya terminaste y verificaste, llama a la herramienta finish con el resumen y la verificación.' });
      continue;
    }

    for (const call of calls.slice(0, 4)) {
      if (stopped()) break;
      metrics.toolCalls++;
      const name = call.name;
      const fn = name === 'finish' ? null : ws.tools[name];
      if (name !== 'finish' && !fn) {
        metrics.invalidCalls++;
        pushResult(name || '?', 'Error: la herramienta "' + name + '" no existe. Usa una de: ' + toolList(ws).map((t) => t.function.name).join(', '), call);
        continue;
      }
      if (name === 'finish') {
        metrics.validCalls++;
        if (metrics.edits > 0 && !metrics.ranAfterEdit && !(call.args && call.args.force) && nudges < 2) {
          nudges++;
          pushResult('finish', 'Aún no verificaste el cambio: ejecuta la prueba o compilación correspondiente con run_command y luego vuelve a llamar a finish con el código de salida real.', call);
          continue;
        }
        finished = { summary: cleanSummary(call.args.summary) || 'Terminé.', verification: String(call.args.verification || '').trim() };
        break;
      }
      const sig = name + JSON.stringify(call.args);
      sigs.set(sig, (sigs.get(sig) || 0) + 1);
      emit({ type: 'tool', name, args: redactArgs(call.args), step });
      let r;
      try { r = await fn(call.args || {}); metrics.validCalls++; }
      catch (e) { metrics.invalidCalls++; r = { ok: false, text: 'Error: ' + (e && e.message || e) }; }
      if (/^(str_replace|write_file|apply_patch|delete_file)$/.test(name) && r.ok !== false && !/^Error/.test(r.text)) { metrics.edits++; lastEditStep = step; metrics.ranAfterEdit = false; }
      if (name === 'run_command' && r.exitCode !== undefined) {
        metrics.commands.push({ command: r.command, exitCode: r.exitCode, ms: r.ms, step, output: clip(r.output || '', 4000) });
        if (lastEditStep >= 0) metrics.ranAfterEdit = true;
      }
      let text = scrub(r.text || '');
      if (sigs.get(sig) >= 3) text += '\n[Aviso de Kitsu: ya hiciste exactamente esta misma llamada ' + sigs.get(sig) + ' veces. Cambia de estrategia.]';
      emit({ type: 'tool-result', name, ok: r.ok !== false && !/^Error/.test(r.text || ''), text: clip(text, 6000), exitCode: r.exitCode, step });
      pushResult(name, text, call);
    }
    if (finished) break;
  }

  function pushResult(name, text, call) {
    if (mode === 'native' && call.native) messages.push({ role: 'tool', content: text, tool_name: name, kitsuTool: true });
    else messages.push({ role: 'user', content: `Resultado de ${name}:\n${text}`, kitsuTool: true });
  }
  function redactArgs(a) {
    const o = { ...(a || {}) };
    for (const k of ['content', 'patch', 'new_string', 'old_string']) if (typeof o[k] === 'string' && o[k].length > 400) o[k] = o[k].slice(0, 400) + ' …';
    return o;
  }
  async function finalize(status, err) {
    const diffRes = ws.tools.git_diff ? await ws.tools.git_diff({}).catch(() => ({ diff: '' })) : { diff: '' };
    const diff = diffRes.diff || ws.sessionDiff();
    const report = {
      status, error: err || '', model, client: 'Kitsu Agente', where: 'local · ' + OLLAMA.replace(/^https?:\/\//, ''),
      task, summary: finished ? finished.summary : (status === 'stopped' ? 'Detenido por ti.' : status === 'max-steps' ? 'Llegué al límite de pasos sin terminar.' : ''),
      verification: finished ? finished.verification : '', commands: metrics.commands, files: ws.changedFiles(), diff: scrub(diff),
      ms: Date.now() - t0, steps: metrics.steps, tps: metrics.evalNs ? metrics.evalTokens / (metrics.evalNs / 1e9) : 0,
      evalTokens: metrics.evalTokens, toolCalls: metrics.toolCalls, validCalls: metrics.validCalls, invalidCalls: metrics.invalidCalls, mode: metrics.mode,
      verified: metrics.commands.length > 0 && metrics.ranAfterEdit, lastCommand: metrics.commands[metrics.commands.length - 1] || null,
      transcript: messages.slice(1).filter((m) => m.role !== 'system').map(({ kitsuTool, ...m }) => ({ role: m.role, content: scrub(String(m.content || '')).slice(0, 4000) }))
    };
    emit({ type: 'done', report });
    return report;
  }

  if (stopped()) return finalize('stopped');
  if (!finished) return finalize('max-steps');
  return finalize('ok');
}

// ---------- Revisor opcional: un segundo modelo revisa el diff ----------
async function review({ model, task, report, numCtx, keepAlive, signal, onEvent }) {
  const emit = (ev) => { try { onEvent && onEvent(ev); } catch (e) {} };
  const last = report.lastCommand;
  const prompt = `Eres revisor de código. Revisa este cambio hecho por otro modelo.
TAREA: ${report.task}
RESUMEN DEL AUTOR: ${report.summary}
VERIFICACIÓN: ${last ? `$ ${last.command} → código ${last.exitCode}\n${clip(last.output || '', 1500)}` : 'ninguna'}
DIFF:
${clip(report.diff || '(sin cambios)', 9000)}

Responde SOLO JSON: {"verdict":"ok"|"cambios","issues":["..."],"comment":"breve, en español"}.
Marca "cambios" solo si hay un error real (bug, prueba modificada para hacer trampa, falta verificar, rompe otra cosa).`;
  emit({ type: 'review-start', model });
  const r = await ollamaChat({ model, messages: [{ role: 'user', content: prompt }], format: 'json', think: false, keep_alive: keepAlive != null ? keepAlive : '5m', options: { temperature: 0.1, num_ctx: numCtx || 8192, num_predict: 700 } }, { signal, onDelta: (d) => emit({ type: 'review-delta', text: d }) })
    .catch(async (e) => { if (/does not support thinking/i.test(String(e.body || e.message))) return ollamaChat({ model, messages: [{ role: 'user', content: prompt }], format: 'json', keep_alive: keepAlive, options: { temperature: 0.1, num_ctx: numCtx || 8192, num_predict: 700 } }, { signal }); throw e; });
  let out = {}; try { out = JSON.parse(String(r.content).replace(/<think>[\s\S]*?<\/think>/g, '')); } catch (e) { out = extractJsonObjects(r.content)[0] || {}; }
  const res = { model, verdict: out.verdict === 'cambios' ? 'cambios' : 'ok', issues: Array.isArray(out.issues) ? out.issues.map(String).slice(0, 8) : [], comment: String(out.comment || '').slice(0, 800) };
  emit({ type: 'review', ...res });
  return res;
}

async function unloadModel(model) {
  try { await fetch(OLLAMA + '/api/generate', { method: 'POST', body: JSON.stringify({ model, keep_alive: 0 }), signal: AbortSignal.timeout(8000) }); } catch (e) {}
}

module.exports = { runTask, review, unloadModel, ollamaChat, parseTextCalls, extractJsonObjects, toolList, TOOL_DEFS, OLLAMA };
