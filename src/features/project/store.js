// Proyectos ilimitados, conversaciones y automatizaciones. Todo en JSON local (carpeta de datos de Kitsu).
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { scrub } = require('./workspace');

module.exports = function createStore(dataDir) {
  const root = path.join(dataDir, 'kitsu-proyectos');
  const idxFile = path.join(root, 'proyectos.json');
  fs.mkdirSync(root, { recursive: true });
  const id = () => crypto.randomBytes(6).toString('hex');
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return d; } };
  const writeJson = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(o, null, 1)); fs.renameSync(tmp, f); };

  let projects = readJson(idxFile, []);
  const save = () => writeJson(idxFile, projects);
  const pdir = (pid) => path.join(root, pid);

  function list() { return projects.slice().sort((a, b) => (b.updated || 0) - (a.updated || 0)); }
  function get(pid) { return projects.find((p) => p.id === pid) || null; }
  function create({ name, folder = '', instructions = '', color = '' }) {
    const p = { id: id(), name: String(name || (folder ? path.basename(folder) : 'Proyecto nuevo')).slice(0, 80), folder: folder || '', instructions, color: color || ['#ff8a3d', '#7c5cff', '#22c1a5', '#f2c94c', '#ef5da8', '#4aa3ff'][projects.length % 6], created: Date.now(), updated: Date.now(), automations: [] };
    projects.push(p); save(); fs.mkdirSync(path.join(pdir(p.id), 'conocimiento'), { recursive: true });
    return p;
  }
  function update(pid, patch) {
    const p = get(pid); if (!p) throw new Error('Proyecto no encontrado');
    for (const k of ['name', 'folder', 'instructions', 'color', 'model', 'reviewer', 'automations', 'pinned', 'repo', 'isDefault']) if (k in patch) p[k] = patch[k];
    p.updated = Date.now(); save(); return p;
  }
  function remove(pid) {
    projects = projects.filter((p) => p.id !== pid); save();
    try { fs.rmSync(pdir(pid), { recursive: true, force: true }); } catch (e) {}   // solo datos de Kitsu; tu carpeta de código no se toca
  }
  function touch(pid) { const p = get(pid); if (p) { p.updated = Date.now(); save(); } }

  // ---- Conversaciones ----
  const tdir = (pid) => path.join(pdir(pid), 'conversaciones');
  function threads(pid) {
    const d = tdir(pid); let out = [];
    try { out = fs.readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => { const t = readJson(path.join(d, f), null); return t && { id: t.id, title: t.title, mode: t.mode, updated: t.updated, count: (t.messages || []).length }; }).filter(Boolean); } catch (e) {}
    return out.sort((a, b) => b.updated - a.updated);
  }
  function thread(pid, tid) { return readJson(path.join(tdir(pid), tid + '.json'), null); }
  function newThread(pid, { title = 'Nueva conversación', mode = 'agent' } = {}) { const t = { id: id(), title, mode, created: Date.now(), updated: Date.now(), messages: [] }; writeJson(path.join(tdir(pid), t.id + '.json'), t); touch(pid); return t; }
  function saveThread(pid, t) {
    t.updated = Date.now();
    for (const m of t.messages) if (typeof m.content === 'string') m.content = scrub(m.content);
    writeJson(path.join(tdir(pid), t.id + '.json'), t); touch(pid);
  }
  function deleteThread(pid, tid) { try { fs.unlinkSync(path.join(tdir(pid), tid + '.json')); } catch (e) {} }

  // ---- Conocimiento (archivos del proyecto, sin límite de cantidad) ----
  const kdir = (pid) => path.join(pdir(pid), 'conocimiento');
  function knowledge(pid) {
    try { return fs.readdirSync(kdir(pid)).filter((f) => f.endsWith('.json')).map((f) => { const k = readJson(path.join(kdir(pid), f), {}); return { id: f.replace(/\.json$/, ''), name: k.name, kind: k.kind, chars: (k.text || '').length, bytes: k.bytes, added: k.added, error: k.error || '', hasImage: !!k.image }; }); } catch (e) { return []; }
  }
  function knowledgeDocs(pid) { try { return fs.readdirSync(kdir(pid)).filter((f) => f.endsWith('.json')).map((f) => readJson(path.join(kdir(pid), f), {})); } catch (e) { return []; } }
  function addKnowledge(pid, doc) { const kid = id(); writeJson(path.join(kdir(pid), kid + '.json'), { ...doc, path: undefined, added: Date.now() }); touch(pid); return kid; }
  function removeKnowledge(pid, kid) { try { fs.unlinkSync(path.join(kdir(pid), kid + '.json')); } catch (e) {} }

  return { root, list, get, create, update, remove, threads, thread, newThread, saveThread, deleteThread, knowledge, knowledgeDocs, addKnowledge, removeKnowledge, newId: id };
};
