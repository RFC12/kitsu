// Memoria local persistente para Kitsu (estilo Mark-LVI): guarda datos que le pides
// recordar y los puede recitar u olvidar. Se guarda en userData/memory.json.
const fs = require('fs');
const path = require('path');

module.exports = function createMemory(ctx) {
  const file = () => path.join(ctx.userDataDir(), 'memory.json');
  function load() { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return []; } }
  function save(list) { try { fs.writeFileSync(file(), JSON.stringify(list.slice(-200), null, 0)); } catch {} }

  function remember(text) {
    text = String(text || '').trim();
    if (!text) return false;
    const list = load();
    if (list.some((e) => e.text.toLowerCase() === text.toLowerCase())) return true; // ya estaba
    list.push({ text, at: Date.now() });
    save(list);
    return true;
  }
  function all() { return load().map((e) => e.text); }
  function recall(query) {
    const list = load();
    if (!query) return list.map((e) => e.text);
    const q = query.toLowerCase();
    return list.filter((e) => e.text.toLowerCase().includes(q)).map((e) => e.text);
  }
  function forget(query) {
    const list = load();
    if (!query || /^(todo|todas?|all|nada)$/i.test(query.trim())) { save([]); return list.length; }
    const q = query.toLowerCase();
    const keep = list.filter((e) => !e.text.toLowerCase().includes(q));
    const removed = list.length - keep.length;
    save(keep);
    return removed;
  }
  // texto breve para darle contexto al cerebro (Ollama)
  function contextText(max) {
    const items = all();
    if (!items.length) return '';
    return 'Datos que el usuario te pidió recordar: ' + items.slice(-(max || 20)).map((t) => '- ' + t).join('; ');
  }

  return { remember, all, recall, forget, contextText };
};
