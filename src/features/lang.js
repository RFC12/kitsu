// Idiomas de Kitsu: el asistente responde, razona y explica lo que hace en el idioma elegido
// (por defecto, el de tu Windows). Compartido por el chat, el asistente de PC, el agente, el zorro y el traductor.
'use strict';
const LANGS = {
  es: { name: 'Español', en: 'Spanish', flag: '🇪🇸', tl: 'Español' },
  en: { name: 'English', en: 'English', flag: '🇬🇧', tl: 'Inglés' },
  pt: { name: 'Português', en: 'Portuguese', flag: '🇧🇷', tl: 'Portugués' },
  fr: { name: 'Français', en: 'French', flag: '🇫🇷', tl: 'Francés' },
  de: { name: 'Deutsch', en: 'German', flag: '🇩🇪', tl: 'Alemán' },
  it: { name: 'Italiano', en: 'Italian', flag: '🇮🇹', tl: 'Italiano' },
  ja: { name: '日本語', en: 'Japanese', flag: '🇯🇵', tl: 'Japonés' },
  zh: { name: '中文', en: 'Simplified Chinese', flag: '🇨🇳', tl: 'Chino' },
  ko: { name: '한국어', en: 'Korean', flag: '🇰🇷', tl: 'Coreano' },
  ru: { name: 'Русский', en: 'Russian', flag: '🇷🇺', tl: 'Ruso' }
};
/** Código de idioma a partir de la configuración y del idioma del sistema (es-CO → es). */
function resolve(cfgLang, systemLocale) {
  if (cfgLang && LANGS[cfgLang]) return cfgLang;
  const sys = String(systemLocale || process.env.LANG || 'es').toLowerCase().slice(0, 2);
  return LANGS[sys] ? sys : 'es';
}
/** Instrucción para el modelo: responder y razonar en ese idioma. */
function instruction(code) {
  const L = LANGS[code] || LANGS.es;
  return `LANGUAGE: Always write to the user in ${L.en} (${L.name}) — answers, explanations, step descriptions, summaries and, if you think before answering, your reasoning too. Only switch language if the user explicitly asks for another one. Keep code, commands, file paths and proper names unchanged.`;
}
module.exports = { LANGS, resolve, instruction };
