// Funciones compartidas por el popup y el service worker
const KITSU = 'http://127.0.0.1:47321';

async function kitsuPost(path, body) {
  const res = await fetch(KITSU + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Kitsu': '1' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('Kitsu respondió ' + res.status);
}

async function kitsuAlive() {
  try { const r = await fetch(KITSU + '/ping', { headers: { 'X-Kitsu': '1' } }); return r.ok; } catch { return false; }
}

// Lee título, URL, selección y texto de la pestaña activa
async function readTab(tabId) {
  const [{ result }] = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({
      title: document.title,
      url: location.href,
      selection: String(getSelection() || '').trim(),
      text: (document.body ? document.body.innerText : '').replace(/\n{3,}/g, '\n\n').slice(0, 14000)
    })
  });
  return result;
}

const PROMPTS = {
  summarize: (p) => `Resume esta página en puntos clave y dime lo más importante.\n\nTítulo: ${p.title}\nURL: ${p.url}\n\n${p.text}`,
  explain: (p) => `Explícame de forma sencilla este texto (de "${p.title}"):\n\n"""${p.selection}"""`,
  translate: (p, lang = 'español') => `Traduce al ${lang} este texto, manteniendo el tono:\n\n"""${p.selection}"""`,
  ask: (p) => `Sobre este texto de ${p.url}:\n\n"""${p.selection}"""\n\n`,
  link: (url) => `¿Qué es o qué encontraré en este enlace? ${url}`
};
