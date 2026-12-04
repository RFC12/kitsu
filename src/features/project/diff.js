// Diff unificado de líneas (algoritmo de Myers), sin dependencias.
// Se usa para enseñar los cambios aunque el proyecto no tenga Git.
'use strict';

function splitLines(s) {
  const t = String(s == null ? '' : s).replace(/\r\n/g, '\n');
  if (!t) return [];
  const a = t.split('\n');
  if (a[a.length - 1] === '') a.pop();
  return a;
}

// Devuelve la secuencia de operaciones: [' '|'-'|'+', línea]
function editScript(a, b) {
  const n = a.length, m = b.length, max = n + m;
  if (max === 0) return [];
  // Recorta prefijo y sufijo comunes (acelera mucho los archivos grandes)
  let pre = 0; while (pre < n && pre < m && a[pre] === b[pre]) pre++;
  let suf = 0; while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) suf++;
  const A = a.slice(pre, n - suf), B = b.slice(pre, m - suf);
  const N = A.length, M = B.length, MAX = N + M;
  const ops = [];
  for (let i = 0; i < pre; i++) ops.push([' ', a[i]]);
  if (MAX > 0) {
    if (N * M > 4e6 && MAX > 6000) {
      // Demasiado grande para un diff fino: todo fuera, todo dentro.
      for (const l of A) ops.push(['-', l]);
      for (const l of B) ops.push(['+', l]);
    } else {
      const V = new Map(); V.set(1, 0);
      const trace = [];
      let done = false;
      for (let d = 0; d <= MAX && !done; d++) {
        trace.push(new Map(V));
        for (let k = -d; k <= d; k += 2) {
          let x;
          if (k === -d || (k !== d && (V.get(k - 1) ?? -1) < (V.get(k + 1) ?? -1))) x = V.get(k + 1) ?? 0;
          else x = (V.get(k - 1) ?? 0) + 1;
          let y = x - k;
          while (x < N && y < M && A[x] === B[y]) { x++; y++; }
          V.set(k, x);
          if (x >= N && y >= M) { done = true; break; }
        }
      }
      // Reconstrucción hacia atrás
      let x = N, y = M; const rev = [];
      for (let d = trace.length - 1; d >= 0; d--) {
        const Vd = trace[d]; const k = x - y;
        let prevK;
        if (k === -d || (k !== d && (Vd.get(k - 1) ?? -1) < (Vd.get(k + 1) ?? -1))) prevK = k + 1; else prevK = k - 1;
        const prevX = Vd.get(prevK) ?? 0, prevY = prevX - prevK;
        while (x > prevX && y > prevY) { rev.push([' ', A[x - 1]]); x--; y--; }
        if (d > 0) { if (x === prevX) rev.push(['+', B[y - 1]]); else rev.push(['-', A[x - 1]]); }
        x = prevX; y = prevY;
      }
      rev.reverse();
      for (const o of rev) ops.push(o);
    }
  }
  for (let i = n - suf; i < n; i++) ops.push([' ', a[i]]);
  return ops;
}

function unified(oldText, newText, file, ctx = 3) {
  const a = splitLines(oldText), b = splitLines(newText);
  const ops = editScript(a, b);
  if (!ops.some((o) => o[0] !== ' ')) return '';
  const head = [`--- ${oldText == null ? '/dev/null' : 'a/' + file}`, `+++ ${newText == null ? '/dev/null' : 'b/' + file}`];
  const out = [];
  // agrupa en bloques con contexto
  let i = 0, ai = 0, bi = 0;
  const pos = ops.map((o) => { const p = [ai, bi]; if (o[0] !== '+') ai++; if (o[0] !== '-') bi++; return p; });
  while (i < ops.length) {
    while (i < ops.length && ops[i][0] === ' ') i++;
    if (i >= ops.length) break;
    let start = Math.max(0, i - ctx), end = i;
    // extiende mientras haya cambios a menos de 2*ctx
    let j = i;
    while (j < ops.length) {
      if (ops[j][0] !== ' ') { end = j; j++; continue; }
      let k = j; while (k < ops.length && ops[k][0] === ' ') k++;
      if (k < ops.length && k - j <= ctx * 2) { j = k; continue; }
      break;
    }
    end = Math.min(ops.length - 1, end + ctx);
    const slice = ops.slice(start, end + 1);
    const aStart = pos[start][0] + 1, bStart = pos[start][1] + 1;
    const aLen = slice.filter((o) => o[0] !== '+').length, bLen = slice.filter((o) => o[0] !== '-').length;
    out.push(`@@ -${aLen ? aStart : aStart - 1},${aLen} +${bLen ? bStart : bStart - 1},${bLen} @@`);
    for (const o of slice) out.push(o[0] + o[1]);
    i = end + 1;
  }
  return head.concat(out).join('\n') + '\n';
}

function stats(diffText) {
  let add = 0, del = 0;
  for (const l of String(diffText || '').split('\n')) {
    if (l.startsWith('+++') || l.startsWith('---')) continue;
    if (l.startsWith('+')) add++; else if (l.startsWith('-')) del++;
  }
  return { add, del };
}

// Aplica un parche unificado (uno o varios archivos) sobre textos. Tolera desplazamientos de líneas.
function parsePatch(patch) {
  const files = []; let cur = null, hunk = null;
  for (const raw of String(patch || '').replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n')) {
    if (raw.startsWith('--- ')) { cur = { from: raw.slice(4).trim().replace(/^a\//, ''), to: '', hunks: [] }; files.push(cur); hunk = null; continue; }
    if (raw.startsWith('+++ ') && cur) { cur.to = raw.slice(4).trim().replace(/^b\//, ''); continue; }
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(raw);
    if (m && cur) { hunk = { aStart: +m[1], lines: [] }; cur.hunks.push(hunk); continue; }
    if (hunk && (raw[0] === ' ' || raw[0] === '-' || raw[0] === '+')) hunk.lines.push(raw);
    else if (hunk && raw === '') hunk.lines.push(' ');
  }
  for (const f of files) { f.from = f.from.replace(/\t.*$/, ''); f.to = f.to.replace(/\t.*$/, ''); }
  return files;
}

function applyHunks(text, hunks) {
  const crlf = /\r\n/.test(text || '');
  let lines = splitLines(text || '');
  let offset = 0;
  for (const h of hunks) {
    const oldL = h.lines.filter((l) => l[0] !== '+').map((l) => l.slice(1));
    const newL = h.lines.filter((l) => l[0] !== '-').map((l) => l.slice(1));
    const want = Math.max(0, h.aStart - 1 + offset);
    const matchAt = (p) => oldL.every((l, i) => lines[p + i] !== undefined && lines[p + i].trimEnd() === l.trimEnd());
    let at = -1;
    for (let d = 0; d < Math.max(lines.length, 1) + 1 && at < 0; d++) {
      if (want - d >= 0 && matchAt(want - d)) at = want - d;
      else if (want + d <= lines.length - oldL.length && matchAt(want + d)) at = want + d;
    }
    if (oldL.length === 0) at = Math.min(want, lines.length);
    if (at < 0) throw new Error('Un bloque del parche no coincide con el archivo (cerca de la línea ' + h.aStart + '). Lee el archivo y usa str_replace.');
    lines.splice(at, oldL.length, ...newL);
    offset += newL.length - oldL.length;
  }
  return lines.join(crlf ? '\r\n' : '\n') + (lines.length ? (crlf ? '\r\n' : '\n') : '');
}

module.exports = { unified, stats, parsePatch, applyHunks, splitLines };
