importScripts('kitsu.js');

chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({ id: 'explain', title: 'Kitsu: explícame "%s"', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'translate', title: 'Kitsu: traduce "%s" al español', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'ask', title: 'Kitsu: preguntar sobre "%s"…', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'search', title: 'Kitsu: buscar "%s" en Google', contexts: ['selection'] });
    chrome.contextMenus.create({ id: 'summarize', title: 'Kitsu: resume esta página', contexts: ['page'] });
    chrome.contextMenus.create({ id: 'link', title: 'Kitsu: ¿qué hay en este enlace?', contexts: ['link'] });
  });
});

async function flash(ok) {
  await chrome.action.setBadgeBackgroundColor({ color: ok ? '#FF8A3D' : '#E2566B' });
  await chrome.action.setBadgeText({ text: ok ? 'OK' : '!' });
  setTimeout(() => chrome.action.setBadgeText({ text: '' }), 2500);
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  try {
    const p = { title: tab.title, url: tab.url, selection: info.selectionText || '', text: '' };
    if (info.menuItemId === 'summarize') Object.assign(p, await readTab(tab.id));
    switch (info.menuItemId) {
      case 'explain': await kitsuPost('/ask', { text: PROMPTS.explain(p) }); break;
      case 'translate': await kitsuPost('/ask', { text: PROMPTS.translate(p) }); break;
      case 'ask': await kitsuPost('/ask', { text: PROMPTS.ask(p), send: false }); break;
      case 'search': await kitsuPost('/command', { text: 'busca ' + p.selection }); break;
      case 'summarize': await kitsuPost('/ask', { text: PROMPTS.summarize(p) }); break;
      case 'link': await kitsuPost('/ask', { text: PROMPTS.link(info.linkUrl) }); break;
    }
    flash(true);
  } catch (e) {
    flash(false);
  }
});

chrome.commands.onCommand.addListener(async (cmd, tab) => {
  if (cmd !== 'ask-selection' || !tab) return;
  try {
    const p = await readTab(tab.id);
    await kitsuPost('/ask', p.selection ? { text: PROMPTS.ask(p), send: false } : { text: PROMPTS.summarize(p) });
    flash(true);
  } catch { flash(false); }
});
