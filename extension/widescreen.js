// Kitsu Widescreen — estira el video a los extremos de la pantalla en cualquier web/reproductor.
// Atajos:  Alt+W = pantalla completa estirada (quita barras negras)
//          Alt+Shift+W = rellena sin deformar (recorta un poco)
//          Esc / Alt+W de nuevo = salir
(function () {
  if (window.__kitsuWS) return;
  window.__kitsuWS = true;

  var STYLE_ID = 'kitsu-ws-style';
  var mode = null; // 'fill' | 'cover' | null

  function biggestVideo() {
    var vids = Array.prototype.slice.call(document.querySelectorAll('video'));
    if (!vids.length) return null;
    // Prioriza el que se está reproduciendo; si no, el de mayor área visible.
    vids.sort(function (a, b) {
      var pa = (!a.paused && !a.ended) ? 1 : 0, pb = (!b.paused && !b.ended) ? 1 : 0;
      if (pa !== pb) return pb - pa;
      return (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight);
    });
    return vids[0];
  }

  function playerContainer(v) {
    // YouTube y la mayoría de reproductores: sube al contenedor del reproductor.
    return document.querySelector('#movie_player')
        || v.closest('.html5-video-player, .video-js, .jwplayer, .plyr, .shaka-video-container, [data-vjs-player]')
        || v.parentElement || v;
  }

  function applyStyle(fit) {
    removeStyle();
    var el = document.createElement('style');
    el.id = STYLE_ID;
    // Estira el <video> dentro de su reproductor en pantalla completa.
    el.textContent =
      'video{object-fit:' + fit + ' !important;width:100% !important;height:100% !important;' +
      'max-width:none !important;max-height:none !important;left:0 !important;top:0 !important;}';
    (document.head || document.documentElement).appendChild(el);
  }
  function removeStyle() {
    var e = document.getElementById(STYLE_ID);
    if (e) e.parentNode.removeChild(e);
  }

  function toast(msg) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;z-index:2147483647;left:50%;top:7%;transform:translateX(-50%);' +
      'background:rgba(20,16,10,.92);color:#FFC861;font:600 14px system-ui,Segoe UI,sans-serif;' +
      'padding:9px 16px;border-radius:12px;border:1px solid #6b5a2e;box-shadow:0 6px 24px rgba(0,0,0,.4);' +
      'pointer-events:none;transition:opacity .4s;';
    document.documentElement.appendChild(t);
    setTimeout(function () { t.style.opacity = '0'; }, 1100);
    setTimeout(function () { if (t.parentNode) t.parentNode.removeChild(t); }, 1600);
  }

  function enter(fit) {
    var v = biggestVideo();
    if (!v) { toast('No encontré ningún video 🧐'); return; }
    var cont = playerContainer(v);
    mode = fit;
    applyStyle(fit);
    var fsEl = document.fullscreenElement;
    if (!fsEl) {
      var p = (cont.requestFullscreen && cont.requestFullscreen())
           || (cont.webkitRequestFullscreen && cont.webkitRequestFullscreen());
      if (p && p.catch) p.catch(function () {});
    }
    toast(fit === 'fill' ? '🖥️ Widescreen: estirado a los bordes' : '🖥️ Widescreen: relleno sin deformar');
  }

  function exit() {
    mode = null;
    removeStyle();
    if (document.fullscreenElement && document.exitFullscreen) { try { document.exitFullscreen(); } catch (e) {} }
  }

  document.addEventListener('keydown', function (e) {
    if (!e.altKey || e.ctrlKey || e.metaKey) return;
    var k = (e.key || '').toLowerCase();
    if (k !== 'w') return;
    e.preventDefault(); e.stopPropagation();
    var want = e.shiftKey ? 'cover' : 'fill';
    if (mode === want) exit(); else enter(want);
  }, true);

  // Si el usuario sale de pantalla completa por su cuenta, limpia el estilo.
  document.addEventListener('fullscreenchange', function () {
    if (!document.fullscreenElement && mode) { mode = null; removeStyle(); }
  });
})();
