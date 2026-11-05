// Content script (mundo aislado): inyecta el neutralizador en la página y, además,
// quita los muros/overlays "Ad-Blocker Detected" y reactiva el scroll si lo bloquearon.
(function () {
  // El neutralizador (adblock-page.js) ya corre en el mundo principal vía manifest.
  // Aquí solo quitamos el muro visual y reactivamos el scroll.
  let enabled = true;
  try { chrome.storage && chrome.storage.local.get(['kitsuAdblock'], (d) => { if (d && d.kitsuAdblock === false) enabled = false; }); } catch (e) {}
  try { chrome.storage && chrome.storage.onChanged.addListener((c) => { if (c.kitsuAdblock) enabled = c.kitsuAdblock.newValue !== false; }); } catch (e) {}

  const KW = /(ad-?block|bloqueador|desactiva|disable.*ad.?block|whitelist|lista blanca|pausa.*bloqueador|turn off.*ad)/i;
  const SCROLL_KILL = /(no-?scroll|noscroll|modal-open|overflow-hidden|scroll-lock|locked|adblock|blur)/i;

  function looksLikeWall(el) {
    try {
      const t = (el.innerText || '').trim();
      if (t.length < 8 || t.length > 1200) return false;
      return KW.test(t) && /(block|bloque|desactiv|disable|whitelist|lista blanca|pausa|turn off)/i.test(t);
    } catch (e) { return false; }
  }
  function isBlockingOverlay(el) {
    try {
      const s = getComputedStyle(el);
      if (s.display === 'none' || s.visibility === 'hidden') return false;
      if ((s.position === 'fixed' || s.position === 'absolute') && parseInt(s.zIndex || '0', 10) >= 1000) {
        const r = el.getBoundingClientRect();
        return r.width > innerWidth * 0.5 && r.height > innerHeight * 0.5;
      }
    } catch (e) {}
    return false;
  }
  function unlockScroll() {
    for (const el of [document.documentElement, document.body]) {
      if (!el) continue;
      try {
        el.style.setProperty('overflow', 'auto', 'important');
        el.style.setProperty('position', 'static', 'important');
        el.style.setProperty('filter', 'none', 'important');
        [...el.classList].forEach((c) => { if (SCROLL_KILL.test(c)) el.classList.remove(c); });
      } catch (e) {}
    }
  }
  function sweep() {
    if (!enabled) return;
    let hit = false;
    try {
      const nodes = document.querySelectorAll('div,section,aside,dialog,[class*="modal"],[class*="overlay"],[id*="adblock"],[class*="adblock"]');
      for (const el of nodes) {
        if (isBlockingOverlay(el) && looksLikeWall(el)) { el.remove(); hit = true; }
      }
      // quitar desenfoque que a veces ponen sobre todo el contenido
      document.querySelectorAll('[style*="blur"]').forEach((el) => { try { if (/blur/i.test(el.style.filter)) el.style.setProperty('filter', 'none', 'important'); } catch (e) {} });
    } catch (e) {}
    if (hit) unlockScroll();
  }

  // debounce para no recorrer el DOM en cada mutación
  let pending = null;
  const schedule = () => { if (pending) return; pending = setTimeout(() => { pending = null; sweep(); }, 250); };

  const start = () => {
    try { new MutationObserver(schedule).observe(document.documentElement, { childList: true, subtree: true }); } catch (e) {}
    sweep();
  };
  if (document.documentElement) start(); else document.addEventListener('DOMContentLoaded', start);

  // barrido periódico corto por si el muro aparece con retraso (~20 s)
  let n = 0; const iv = setInterval(() => { sweep(); if (++n > 40) clearInterval(iv); }, 500);
})();
