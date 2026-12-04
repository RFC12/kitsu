// Mantiene al día el PATH de Kitsu sin reiniciarlo.
// Un programa abierto conserva el PATH que tenía al arrancar: si instalas Git, gh, Node o Python
// después, Kitsu no los "ve". Aquí releemos el PATH actual de Windows (registro del sistema y del
// usuario) y añadimos las carpetas de instalación conocidas, para detectarlos al momento.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const IS_WIN = process.platform === 'win32';
const expand = (s) => String(s || '').replace(/%([^%]+)%/g, (m, k) => process.env[k] || process.env[k.toUpperCase()] || m);

function regPath(key) {
  try {
    const out = execFileSync('reg', ['query', key, '/v', 'Path'], { encoding: 'utf8', windowsHide: true, timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = /Path\s+REG_(?:EXPAND_)?SZ\s+(.*)/i.exec(out);
    return m ? m[1].trim() : '';
  } catch (e) { return ''; }
}

// Carpetas donde suelen quedar los programas que usa Kitsu (aunque el PATH aún no lo sepa)
function knownDirs() {
  const PF = process.env.ProgramFiles || 'C:\\Program Files';
  const PF86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
  const LA = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const RA = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const dirs = [
    path.join(PF, 'Git', 'cmd'), path.join(LA, 'Programs', 'Git', 'cmd'),
    path.join(PF, 'GitHub CLI'), path.join(PF86, 'GitHub CLI'), path.join(LA, 'Programs', 'GitHub CLI'),
    path.join(PF, 'nodejs'), path.join(RA, 'npm'),
    path.join(LA, 'Programs', 'Ollama'), path.join(PF, 'dotnet'),
    path.join(LA, 'Microsoft', 'WinGet', 'Links')
  ];
  try { for (const d of fs.readdirSync(path.join(LA, 'Programs', 'Python'))) if (/^Python3\d+/i.test(d)) dirs.push(path.join(LA, 'Programs', 'Python', d), path.join(LA, 'Programs', 'Python', d, 'Scripts')); } catch (e) {}
  try { for (const d of fs.readdirSync(PF)) if (/^Python3\d+/i.test(d)) dirs.push(path.join(PF, d), path.join(PF, d, 'Scripts')); } catch (e) {}
  return dirs.filter((d) => { try { return fs.statSync(d).isDirectory(); } catch (e) { return false; } });
}

/** Actualiza process.env.PATH con lo nuevo. Devuelve las carpetas añadidas. */
function refreshPath() {
  if (!IS_WIN) return [];
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') || 'Path';
  const cur = String(process.env[key] || '').split(';').filter(Boolean);
  const seen = new Set(cur.map((d) => d.replace(/[\\/]+$/, '').toLowerCase()));
  const fresh = [regPath('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'), regPath('HKCU\\Environment')]
    .join(';').split(';').map((d) => expand(d.trim())).filter(Boolean).concat(knownDirs());
  const added = [];
  for (const d of fresh) { const k = d.replace(/[\\/]+$/, '').toLowerCase(); if (!seen.has(k)) { seen.add(k); added.push(d); } }
  if (added.length) {
    const val = cur.concat(added).join(';');
    process.env[key] = val;
    if (key !== 'PATH') process.env.PATH = val;
  }
  return added;
}

module.exports = { refreshPath, knownDirs };
