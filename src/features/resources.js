// Optimizador dinámico de recursos: ajusta Ollama (y el modo ahorro de Kitsu)
// según la RAM del PC, de forma automática, para no comerse tus recursos.
const os = require('os');

module.exports = function createResources(ctx) {
  // ctx: getConfig, setConfig(patch), unloadBrain(), say(t), isGaming()
  const GB = 1024 * 1024 * 1024;

  function tier() {
    const gb = os.totalmem() / GB;
    const cores = (os.cpus() || []).length || 4;
    if (gb <= 6)  return { name: 'muy baja', keepAlive: '0',   threads: Math.max(2, Math.floor(cores / 4)), numCtx: 2048, low: true };
    if (gb <= 10) return { name: 'baja',     keepAlive: '1m',  threads: Math.max(2, Math.floor(cores / 2)), numCtx: 3072, low: false };
    if (gb <= 20) return { name: 'media',    keepAlive: '5m',  threads: 0, numCtx: 4096, low: false };
    return                 { name: 'alta',    keepAlive: '10m', threads: 0, numCtx: 8192, low: false };
  }

  function apply(announce) {
    const t = tier();
    ctx.setConfig({
      ollamaKeepAlive: t.keepAlive,
      ollamaThreads: t.threads,
      ollamaNumCtx: t.numCtx,
      lowResource: t.low
    });
    if (announce) {
      const gb = Math.round(os.totalmem() / GB);
      ctx.say('Ajusté la IA a tu PC (' + gb + ' GB de RAM, perfil "' + t.name + '"). Así Kitsu no se come tus recursos 🧠💚');
    }
    return t;
  }

  let mon = null;
  function start() {
    if (ctx.getConfig().autoResource === false) return;
    apply(false);
    clearInterval(mon);
    // Vigila la RAM libre: si queda poca, suelta el modelo de Ollama al instante.
    mon = setInterval(() => {
      if (ctx.getConfig().autoResource === false) return;
      const total = os.totalmem(), free = os.freemem();
      const critical = free < Math.max(1.2 * GB, total * 0.08);
      if (critical && !ctx.isGaming?.()) { try { ctx.unloadBrain && ctx.unloadBrain(); } catch {} }
    }, 20000);
  }
  function stop() { clearInterval(mon); mon = null; }

  return { start, stop, apply: () => apply(true), tier };
};
