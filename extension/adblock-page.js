// Corre en el MUNDO PRINCIPAL de la página, antes que sus scripts (world:"MAIN", document_start).
// Hace creer al detector que NO hay bloqueador ni escudos: neutraliza las librerías de
// detección y, sobre todo, hace que las peticiones "cebo" a servidores de anuncios
// PAREZCAN exitosas (aunque Brave Shields las bloquee de verdad en la red).
// No descarga, ejecuta ni muestra anuncios: solo responde al detector.
(function () {
  'use strict';

  // patrones de URLs "cebo" que usan los detectores (redes de anuncios / scripts de detección)
  var BAIT = /(doubleclick\.net|googlesyndication|google-analytics|googletagservices|googletagmanager|adservice\.google|adsystem|adnxs\.com|pagead|amazon-adsystem|scorecardresearch|moatads|adsbygoogle|fundingchoices|popads|propellerads|taboola|outbrain|quantserve|criteo|\/ads\/|\/ads\.|\/adserver|\/advert|ads\.js|advert\.js|detectadblock|blockadblock|fuckadblock|adblock-?detector)/i;
  var isBait = function (u) { try { return !!u && BAIT.test(String(u)); } catch (e) { return false; } };

  try {
    // 1) Señales directas que consultan los detectores
    try { Object.defineProperty(window, 'canRunAds', { value: true, configurable: false }); } catch (e) { window.canRunAds = true; }
    window.canShowAds = true; window.isAdBlockActive = false; window.adblockDetected = false; window.adblock = false;
    window.uabpdl = false; window.uabInject = function () {};

    // 2) Brave: que "isBrave()" diga que NO es Brave (así no asume escudos activos)
    try {
      if (navigator.brave && typeof navigator.brave.isBrave === 'function') {
        navigator.brave.isBrave = function () { return Promise.resolve(false); };
      }
    } catch (e) {}

    // 3) FuckAdBlock / BlockAdBlock: inofensivos (nunca "detectado")
    function FakeAB() {}
    FakeAB.prototype = {
      setOption: function () { return this; }, setOptions: function () { return this; },
      onDetected: function () { return this; },
      onNotDetected: function (cb) { try { if (typeof cb === 'function') setTimeout(cb, 0); } catch (e) {} return this; },
      on: function (d, cb) { if (d === false && typeof cb === 'function') { try { setTimeout(cb, 0); } catch (e) {} } return this; },
      emitEvent: function () { return this; }, clearEvent: function () { return this; },
      check: function () { try { this.emitEvent(); } catch (e) {} return this; },
      _creatBait: function () { return this; }, _destroyBait: function () { return this; }, _checkBait: function () { return this; }
    };
    window.FuckAdBlock = FakeAB; window.BlockAdBlock = FakeAB;
    window.fuckAdBlock = new FakeAB(); window.blockAdBlock = new FakeAB();

    // 4) AdSense: dejar el array "cargado"
    window.adsbygoogle = window.adsbygoogle || []; try { window.adsbygoogle.loaded = true; } catch (e) {}

    // 5) Cebo por altura: un elemento .ad con altura 0 = "bloqueado". Forzamos altura > 0.
    var oh = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight');
    if (oh && oh.get) {
      Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
        configurable: true,
        get: function () {
          var h = oh.get.call(this);
          try { if (h === 0 && /(^|\s)(ad|ads|adsbox|ad-placement|adsbygoogle|doubleclick|banner_ad)(\s|$)/i.test(this.className || '')) return 2; } catch (e) {}
          return h;
        }
      });
    }

    // ---- 6) RED: que las peticiones "cebo" parezcan exitosas (clave contra Brave Shields) ----

    // fetch: devolver una respuesta falsa 200 para URLs de anuncios
    if (window.fetch) {
      var oFetch = window.fetch.bind(window);
      window.fetch = function (input, init) {
        try {
          var u = typeof input === 'string' ? input : (input && input.url) || '';
          if (isBait(u)) return Promise.resolve(new Response('', { status: 200, statusText: 'OK' }));
        } catch (e) {}
        return oFetch(input, init);
      };
    }

    // XMLHttpRequest: simular carga correcta (200) para cebos
    try {
      var RO = XMLHttpRequest.prototype.open, RS = XMLHttpRequest.prototype.send;
      XMLHttpRequest.prototype.open = function (m, u) { this.__bait = isBait(u); return RO.apply(this, arguments); };
      XMLHttpRequest.prototype.send = function () {
        if (this.__bait) {
          var self = this;
          setTimeout(function () {
            try {
              Object.defineProperty(self, 'readyState', { value: 4, configurable: true });
              Object.defineProperty(self, 'status', { value: 200, configurable: true });
              Object.defineProperty(self, 'responseText', { value: '', configurable: true });
              Object.defineProperty(self, 'response', { value: '', configurable: true });
              if (typeof self.onreadystatechange === 'function') self.onreadystatechange(new Event('readystatechange'));
              if (typeof self.onload === 'function') self.onload(new Event('load'));
              self.dispatchEvent(new Event('load'));
            } catch (e) {}
          }, 1);
          return;
        }
        return RS.apply(this, arguments);
      };
    } catch (e) {}

    // Image: que un <img> con src de anuncio dispare onload (no onerror)
    try {
      var imgDesc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
      if (imgDesc && imgDesc.set) {
        Object.defineProperty(HTMLImageElement.prototype, 'src', {
          configurable: true,
          get: function () { return imgDesc.get.call(this); },
          set: function (v) {
            if (isBait(v)) { var self = this; setTimeout(function () { try { if (typeof self.onload === 'function') self.onload(new Event('load')); self.dispatchEvent(new Event('load')); } catch (e) {} }, 1); return; }
            return imgDesc.set.call(this, v);
          }
        });
      }
    } catch (e) {}

    // script: un <script src=ads.js> "carga" bien (sin ejecutar el anuncio) → onload, no onerror
    try {
      var scDesc = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
      if (scDesc && scDesc.set) {
        Object.defineProperty(HTMLScriptElement.prototype, 'src', {
          configurable: true,
          get: function () { return scDesc.get.call(this); },
          set: function (v) {
            if (isBait(v)) { var self = this; setTimeout(function () { try { if (typeof self.onload === 'function') self.onload(new Event('load')); self.dispatchEvent(new Event('load')); } catch (e) {} }, 1); return; }
            return scDesc.set.call(this, v);
          }
        });
      }
    } catch (e) {}

  } catch (e) { /* si algo falla, no rompemos la página */ }
})();
