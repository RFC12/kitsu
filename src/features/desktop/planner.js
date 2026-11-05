// DesktopLayoutEngine — distribución PROPORCIONAL y sin solapamientos.
// El tamaño de cada grupo depende de su nº de elementos; empaquetado por estantes (sin colisiones).

// Tamaño preferido de un grupo según su nº de elementos (icon grid).
function preferredSize(n, preset) {
  const cellW = preset === 'compacto' ? 76 : 86;
  const cellH = preset === 'compacto' ? 68 : 76;
  const headH = 40, padX = 12, padY = 12;
  const cols = Math.min(6, Math.max(2, Math.round(Math.sqrt((n || 1) * 1.3)) || 2));
  const rows = Math.max(1, Math.ceil((n || 1) / cols));
  let w = padX * 2 + cols * cellW;
  let h = headH + padY * 2 + rows * cellH;
  w = Math.max(190, Math.min(560, w));
  h = Math.max(96, Math.min(520, h));
  return { w, h, cols, rows };
}

function overlaps(a, b, gap) {
  return !(a.x + a.width + gap <= b.x || b.x + b.width + gap <= a.x ||
           a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y);
}

// Distribución en COLUMNAS equilibradas (estilo Fences profesional): rellena la columna más corta.
function columnLayout(groups, area, opts) {
  const preset = opts.preset || 'columnas';
  const gap = 20;
  const mX = area.x + 24, mY = area.y + 20;
  const colW = preset === 'compacto' ? 240 : 300;
  const usable = area.width - 48;
  let ncols = Math.max(1, Math.min(5, Math.floor((usable + gap) / (colW + gap)), groups.length || 1));
  const colX = []; for (let i = 0; i < ncols; i++) colX.push(mX + i * (colW + gap));
  const colH = new Array(ncols).fill(mY);      // y actual (alto acumulado) de cada columna
  const placed = [];
  for (const g of groups) {
    const n = g.items ? g.items.length : 0;
    const ps = preferredSize(n, preset);
    // forzar ancho de columna y recalcular filas/alto para ese ancho
    const cols = Math.max(2, Math.floor((colW - 24) / (preset === 'compacto' ? 76 : 86)));
    const rows = Math.max(1, Math.ceil((n || 1) / cols));
    const h = Math.min(520, 40 + 24 + rows * (preset === 'compacto' ? 68 : 76));
    let c = 0; for (let i = 1; i < ncols; i++) if (colH[i] < colH[c]) c = i;   // columna más corta
    placed.push({ name: g.name, items: g.items, x: Math.round(colX[c]), y: Math.round(colH[c]), width: colW, height: h });
    colH[c] += h + gap;
  }
  return placed;
}

// Coloca los grupos en el área de trabajo (que YA excluye la barra de tareas).
function planLayout(groups, area, opts) {
  opts = opts || {};
  if (opts.preset === 'columnas') return columnLayout(groups, area, opts);
  const gap = opts.preset === 'compacto' ? 14 : 20;        // separación mínima (DIP)
  const mX = area.x + 24, mY = area.y + 20;
  const maxRight = area.x + area.width - 16;
  const maxBottom = area.y + area.height - 16;

  let x = mX, y = mY, rowH = 0;
  const placed = [];
  for (const g of groups) {
    const n = g.items ? g.items.length : 0;
    const { w, h } = preferredSize(n, opts.preset);
    if (x + w > maxRight && x > mX) { x = mX; y += rowH + gap; rowH = 0; }  // saltar de fila
    let gy = y;
    if (gy + h > maxBottom) gy = Math.max(mY, maxBottom - h);               // clamp vertical
    let gx = Math.max(mX, Math.min(maxRight - w, x));
    const box = { name: g.name, items: g.items, x: Math.round(gx), y: Math.round(gy), width: w, height: h };
    // red de seguridad: si por algún clamp colisiona con otro, empuja hacia abajo
    let guard = 0;
    while (placed.some((p) => overlaps(box, p, gap)) && guard++ < 40) {
      box.y += rowH > 0 ? rowH + gap : h + gap;
      if (box.y + box.height > maxBottom) { box.y = mY; box.x += w + gap; }
    }
    placed.push(box);
    x = gx + w + gap; rowH = Math.max(rowH, h);
  }
  return placed;
}

// Detección de colisión expuesta (para pruebas/validación).
function hasCollisions(placed, gap) {
  for (let i = 0; i < placed.length; i++) for (let j = i + 1; j < placed.length; j++) if (overlaps(placed[i], placed[j], gap || 0)) return true;
  return false;
}

module.exports = { planLayout, preferredSize, hasCollisions };
