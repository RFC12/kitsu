// Tareas programadas: ejecuta acciones a ciertas horas/días.
// tarea = { id, time:"HH:MM", days:[0-6] (vacío = todos), action, arg, enabled, lastRun:"YYYY-MM-DD HH:MM" }
module.exports = function createTasks(ctx) {
  function tick() {
    const cfg = ctx.getConfig();
    const tasks = cfg.tasks || [];
    if (!tasks.length) return;
    const now = new Date();
    const hhmm = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    const stamp = now.toISOString().slice(0, 10) + ' ' + hhmm;
    let changed = false;
    for (const t of tasks) {
      if (!t.enabled || t.time !== hhmm) continue;
      if (t.days && t.days.length && !t.days.includes(now.getDay())) continue;
      if (t.lastRun === stamp) continue;       // no repetir dentro del mismo minuto
      t.lastRun = stamp; changed = true;
      run(t);
    }
    if (changed) ctx.saveConfig();
  }

  function run(t) {
    ctx.setMood('think');
    ctx.sendFox(`⏰ ${t.label || 'Tarea'}: ¡manos a la obra!`);
    try { ctx.runAction(t.action, t.arg, t); } catch {}
    ctx.notify('Kitsu — tarea programada', t.label || describe(t));
    // una sola vez: se desactiva tras ejecutarse
    if (t.once) { t.enabled = false; ctx.saveConfig(); }
    setTimeout(() => ctx.setMood('normal'), 1500);
  }

  function describe(t) {
    const map = { open: 'Abrir ' + t.arg, search: 'Buscar ' + t.arg, say: t.arg, ask: 'Preguntar: ' + t.arg, clean: 'Limpiar temporales', diag: 'Diagnóstico del PC' };
    return (map[t.action] || t.action);
  }

  return { tick, describe };
};
