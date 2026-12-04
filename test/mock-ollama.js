// Servidor falso de Ollama para probar el agente sin GPU ni modelos.
// Responde con un guion fijo de llamadas a herramientas (como haría un buen modelo).
'use strict';
const http = require('http');

const SCRIPT = [
  { name: 'search_code', arguments: { query: 'applyDiscount' } },
  { name: 'read_file', arguments: { path: 'src/cart.js' } },
  { name: 'str_replace', arguments: { path: 'src/cart.js', old_string: '  return roundMoney(total - percent);', new_string: '  return roundMoney(total * (1 - percent / 100));' } },
  { name: 'run_command', arguments: { command: 'npm test' } },
  { name: 'finish', arguments: { summary: 'applyDiscount restaba el porcentaje como si fuera dinero; ahora aplica total × (1 − p/100).', verification: 'npm test → código 0' } }
];

function start(port = 0) {
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.url === '/api/tags') { res.end(JSON.stringify({ models: [{ name: 'mock-coder:7b', size: 4.7e9, details: { parameter_size: '7B', quantization_level: 'Q4_K_M', family: 'qwen2' } }, { name: 'mock-json:3b', size: 2e9, details: { parameter_size: '3B' } }] })); return; }
      if (req.url === '/api/show') { const j = JSON.parse(body || '{}'); res.end(JSON.stringify({ capabilities: /json/.test(j.model || j.name) ? ['completion'] : ['completion', 'tools'], model_info: { 'qwen2.context_length': 32768 } })); return; }
      if (req.url === '/api/generate') { res.end('{}'); return; }
      if (req.url !== '/api/chat') { res.statusCode = 404; res.end(); return; }
      const j = JSON.parse(body);
      seen.push(j);
      const isJson = /json/.test(j.model);
      if (isJson && j.tools) { res.statusCode = 400; res.end(JSON.stringify({ error: 'registry.ollama.ai/library/mock-json does not support tools' })); return; }
      if (/^review/.test(j.model) || (j.format === 'json' && !j.tools && j.messages.length === 1)) {
        res.write(JSON.stringify({ message: { role: 'assistant', content: '{"verdict":"ok","issues":[],"comment":"Cambio mínimo y verificado."}' }, done: false }) + '\n');
        res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, eval_count: 20, eval_duration: 2e8 }) + '\n');
        return;
      }
      if (!j.tools && !j.format) {   // modo chat
        const sys = j.messages.filter((m) => m.role === 'system').map((m) => m.content).join('\n');
        const txt = /MODO DISEÑO/.test(sys) ? 'Aquí tienes tu diseño:\n```html\n<!doctype html><html><head><style>body{margin:0;display:grid;place-items:center;height:100vh;background:linear-gradient(135deg,#ff8a3d,#8b6cff);font-family:Segoe UI,sans-serif}.c{background:#fff;padding:40px 56px;border-radius:20px;box-shadow:0 20px 60px rgba(0,0,0,.25);text-align:center}h1{margin:0;color:#2a1a10}p{color:#6b5b50}</style></head><body><div class="c"><h1>☕ Zorro Café</h1><p>Café de especialidad · Medellín</p></div></body></html>\n```\nPaleta cálida naranja-violeta.' : /presupuesto/.test(sys) ? 'Según presupuesto.docx, el presupuesto es de 500 zorros.' : 'Hola, soy Kitsu.';
        for (const w of txt.split(' ')) res.write(JSON.stringify({ message: { role: 'assistant', content: w + ' ' }, done: false }) + '\n');
        res.end(JSON.stringify({ message: { role: 'assistant', content: '' }, done: true, eval_count: 12, eval_duration: 3e8 }) + '\n');
        return;
      }
      // ¿Cuántas herramientas ya se ejecutaron en esta conversación?
      const done = j.messages.filter((m) => m.role === 'tool' || (m.role === 'user' && /^Resultado de /.test(m.content || ''))).length;
      const nudged = j.messages.filter((m) => m.role === 'user' && /Aún no verificaste/.test(m.content || '')).length;
      const step = SCRIPT[Math.min(done - nudged, SCRIPT.length - 1)];
      const chunks = [];
      if (isJson) chunks.push({ message: { role: 'assistant', content: JSON.stringify({ tool: step.name, args: step.arguments }) }, done: false });
      else if (/texty/.test(j.model)) chunks.push({ message: { role: 'assistant', content: '```json\n' + JSON.stringify({ name: step.name, arguments: step.arguments }) + '\n```' }, done: false });
      else { chunks.push({ message: { role: 'assistant', content: '' }, done: false }); chunks.push({ message: { role: 'assistant', content: '', tool_calls: [{ function: { name: step.name, arguments: step.arguments } }] }, done: false }); }
      chunks.push({ message: { role: 'assistant', content: '' }, done: true, eval_count: 40, eval_duration: 5e8, prompt_eval_count: 900 });
      for (const c of chunks) res.write(JSON.stringify(c) + '\n');
      res.end();
    });
  });
  return new Promise((r) => server.listen(port, '127.0.0.1', () => r({ server, port: server.address().port, seen })));
}
module.exports = { start, SCRIPT };
