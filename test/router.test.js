// Enrutador inteligente: qué hacer y con qué modelo, según la petición.
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { classify, chooseModel } = require('../src/features/project/router');

const pdf = [{ name: 'Informe.pdf', kind: 'pdf', text: 'Informe de auditoría SGSST 2023…' }];
const img = [{ name: 'captura.png', kind: 'imagen', image: 'AAAA' }];
const GB = 1024 ** 3;
const inst = [
  { name: 'qwen2.5:7b', size: 4.4 * GB, tools: true }, { name: 'qwen2.5-coder:7b', size: 4.7 * GB, tools: true },
  { name: 'deepseek-r1:8b', size: 5.2 * GB, tools: false, thinking: true }, { name: 'qwen2.5vl:7b', size: 6 * GB, vision: true },
  { name: 'glm-4.7-flash', size: 19 * GB, tools: true }
];
const fitOf = (size) => ({ where: size < 7 * GB ? 'gpu' : size < 30 * GB ? 'mixto' : 'no' });

test('documento adjunto + pregunta → analizar documento (aunque haya carpeta)', () => {
  const c = classify('de que trata este pdf?', { attachments: pdf, hasFolder: true });
  assert.strictEqual(c.route, 'docs');
  assert.strictEqual(chooseModel(c, inst, { fitOf }).model, 'qwen2.5:7b');
});
test('pedir un arreglo con carpeta → agente con el modelo de código', () => {
  const c = classify('Encuentra por qué falla esta prueba, corrige el problema y enséñame cómo verificaste el arreglo', { hasFolder: true });
  assert.strictEqual(c.route, 'agent');
  assert.strictEqual(chooseModel(c, inst, { fitOf }).model, 'qwen2.5-coder:7b');
});
test('el banco de pruebas manda para el agente', () => {
  const c = classify('arregla el bug del login', { hasFolder: true });
  assert.strictEqual(chooseModel(c, inst, { fitOf, bench: { recommended: 'glm-4.7-flash' } }).model, 'glm-4.7-flash');
});
test('imagen → visión', () => {
  const c = classify('¿qué ves en esta captura?', { attachments: img });
  assert.strictEqual(c.route, 'vision');
  assert.strictEqual(chooseModel(c, inst, { fitOf }).model, 'qwen2.5vl:7b');
  assert.ok(chooseModel(c, inst.filter((m) => !m.vision), { fitOf }).noVision);
});
test('noticias / actualidad → chat con internet', () => {
  const c = classify('busca en internet las últimas novedades de Ollama');
  assert.strictEqual(c.route, 'chat'); assert.ok(c.web);
});
test('razonar → modelo que razona', () => {
  const c = classify('compara ventajas y desventajas de SQLite y PostgreSQL para mi app');
  assert.strictEqual(chooseModel(c, inst, { fitOf }).model, 'deepseek-r1:8b');
});
test('mencionar un archivo del proyecto → agente', () => {
  const c = classify('qué hace cart.js', { hasFolder: true, files: ['src/cart.js'] });
  assert.strictEqual(c.route, 'agent');
});
test('sin carpeta, pedir cambios → chat (no rompe nada)', () => {
  assert.strictEqual(classify('corrige este código: function x(){}', { hasFolder: false }).route, 'chat');
});
test('diseño → ruta de diseño con modelo de código', () => {
  const c = classify('Diseña una tarjeta de presentación moderna para una cafetería');
  assert.strictEqual(c.route, 'design');
  assert.strictEqual(chooseModel(c, inst, { fitOf }).model, 'qwen2.5-coder:7b');
});
test('creativo → ruta creativa', () => {
  assert.strictEqual(classify('Escribe un cuento corto sobre un zorro').route, 'creative');
  assert.strictEqual(classify('dame ideas para el nombre de mi tienda').route, 'creative');
});
test('documento adjunto manda sobre diseño', () => {
  assert.strictEqual(classify('analiza este documento de que trata?', { attachments: pdf }).route, 'docs');
});
test('preguntas sobre el PC → asistente de PC', () => {
  for (const q of ['PUEDES VER CUANTO ESPACIO ME QUEDA EN MIS DISCOS DUROS?', 'No puedes ver tu mismo la hora en mi pc?', 'que programas tengo instalados', 'cuanta ram estoy usando', 'busca mis archivos pdf de facturas'])
    assert.strictEqual(classify(q, { hasFolder: true }).route, 'pc', q);
  assert.strictEqual(classify('corrige el bug del login', { hasFolder: true }).route, 'agent');
});
test('pantalla e imágenes del PC → asistente de PC; investigar → web', () => {
  assert.strictEqual(classify('que ves en mi pantalla?', {}).route, 'pc');
  assert.strictEqual(classify('investiga cual es la ultima version de node', {}).web, true);
  assert.strictEqual(classify('resume el ultimo parrafo de este texto', {}).web, false);
});
test('web: limpia la consulta y lee resultados de DuckDuckGo y Bing', () => {
  const w = require('../src/features/project/web');
  assert.strictEqual(w.cleanQuery('busca en internet cual es la ultima version de node.js por favor'), 'cual es la ultima version de node.js');
  const ddg = '<a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fes&rut=x">Node.js</a><a class="result__snippet" href="x">Node.js <b>22</b> LTS</a>';
  assert.deepStrictEqual(w.parseDdg(ddg)[0], { title: 'Node.js', url: 'https://nodejs.org/es', snippet: 'Node.js 22 LTS' });
  const bing = '<li class="b_algo"><h2><a href="https://nodejs.org/en/about/previous-releases" h="x">Releases</a></h2><div class="b_caption"><p>Node 22 &amp; 24</p></div></li>';
  assert.deepStrictEqual(w.parseBing(bing)[0], { title: 'Releases', url: 'https://nodejs.org/en/about/previous-releases', snippet: 'Node 22 & 24' });
});
test('agente: limpia restos del protocolo en el resumen', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../src/features/project/agent.js'), 'utf8');
  const fn = new Function(/function cleanSummary[\s\S]*?\r?\n}\r?\n/.exec(src)[0] + 'return cleanSummary;')();
  assert.strictEqual(fn('Finish.summary: Son las 5.\n\nFinish.verification: system_info'), 'Son las 5.');
});

test('agente sin carpeta: pide elegir carpeta para juegos/apps/ports', () => {
  const r = require('../src/features/project/router.js');
  assert.equal(r.classify('optimiza el port de zelda que tengo', {}).needFolder, true);
  assert.equal(r.classify('arregla mi app de facturas', {}).route, 'agent');
  assert.equal(r.classify('parchea F:\\Juegos\\Celeste para que corra a 60', {}).route, 'agent');
  assert.equal(r.classify('optimiza mi pc', {}).route, 'pc');
  assert.equal(r.classify('optimiza el juego', { hasFolder: true }).route, 'agent');
});

test('Qwen4 como modelo de programación', () => {
  const r = require('../src/features/project/router.js');
  const inst = [{ name: 'qwen3-vl:8b-instruct', size: 6e9, tools: true, vision: true }, { name: 'qwen4:35b-a3b-q2', size: 27e9, tools: true }];
  const o = { preferred: 'qwen3-vl:8b-instruct', agentModel: 'qwen4:35b-a3b-q2' };
  assert.equal(r.chooseModel({ route: 'agent', kind: 'code' }, inst, o).model, 'qwen4:35b-a3b-q2');
  assert.equal(r.chooseModel({ route: 'chat', kind: 'general' }, inst, o).model, 'qwen3-vl:8b-instruct');
  assert.equal(r.chooseModel({ route: 'vision', kind: 'vision' }, inst, o).model, 'qwen3-vl:8b-instruct');
  const T = require('../src/features/ollama-tune.js');
  assert.equal(T.pickAgent(['qwen3-vl:8b', 'qwen4:35b-a3b-q2']), 'qwen4:35b-a3b-q2');
});

test('finder: rutas escritas y palabras clave', () => {
  const f = require('../src/features/project/finder.js');
  assert.deepEqual(f.tokens('arregla mi app kitsu').words, ['kitsu']);
});
