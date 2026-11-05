const msg = (t, bad) => { const m = document.getElementById('msg'); m.textContent = t; m.classList.toggle('off', !!bad); };

(async () => {
  const ok = await kitsuAlive();
  const s = document.getElementById('status');
  s.textContent = ok ? 'conectado a tu escritorio ✨' : 'Kitsu no está abierto en el PC';
  if (!ok) msg('Abre Kitsu en tu PC y vuelve a intentarlo.', true);
})();

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

document.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
  try {
    const tab = await activeTab();
    const p = await readTab(tab.id);
    const a = b.dataset.a;
    if (a !== 'summarize' && !p.selection) { msg('Primero selecciona un texto en la página.', true); return; }
    if (a === 'search') await kitsuPost('/command', { text: 'busca ' + p.selection });
    else await kitsuPost('/ask', { text: PROMPTS[a](p) });
    window.close();
  } catch (e) {
    msg(/Cannot access|chrome:\/\//i.test(e.message) ? 'Esta página no permite extensiones.' : 'No pude hablar con Kitsu. ¿Está abierto?', true);
  }
}));

async function sendText() {
  const t = document.getElementById('q').value.trim();
  if (!t) return;
  try { await kitsuPost('/command', { text: t }); window.close(); }
  catch { msg('No pude hablar con Kitsu. ¿Está abierto?', true); }
}
document.getElementById('send').addEventListener('click', sendText);
document.getElementById('q').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendText(); } });
document.getElementById('q').focus();

// interruptor del quita-muros anti-adblock
(function () {
  const cb = document.getElementById('adblock');
  if (!cb) return;
  try { chrome.storage.local.get(['kitsuAdblock'], (d) => { cb.checked = !(d && d.kitsuAdblock === false); }); } catch (e) {}
  cb.addEventListener('change', () => {
    try { chrome.storage.local.set({ kitsuAdblock: cb.checked }); } catch (e) {}
    msg(cb.checked ? 'Quita-muros activado 🛡️ (recarga la página)' : 'Quita-muros desactivado');
  });
})();
