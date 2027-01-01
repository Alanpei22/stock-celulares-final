const CACHE = 'cel-v518';
const SHELL = ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png', 'apple-touch-icon.png', 'mp-logo.png',
  // Banners de las notificaciones: cacheados para que el aviso salga completo
  // aunque el celu esté con mala señal cuando llega el push.
  'push-nuevo.png', 'push-estado.png',
  // Los archivos nuevos que carga index.html desde Plan canje (16/12): si el
  // celu abre la app sin señal justo después de actualizar, igual están.
  // (Igual se piden primero a la red: ver más abajo.)
  'dolar.js', 'owner-mode.js'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
  );
  self.clients.claim();
});

// ¿Lo publicado es esta misma versión? Una sola consulta por pantalla, con un
// tope de 1,5 segundos. true = sí; false = no, o no se pudo saber.
let _version = { t: 0, p: null };
function mismaVersion() {
  if (!_version.p || Date.now() - _version.t > 20000) {
    const pregunta = fetch('sw.js', { cache: 'no-store' }).then(r => (r && r.ok ? r.text() : ''))
      .then(t => t.includes(`const CACHE = '${CACHE}'`)).catch(() => false);
    _version = { t: Date.now(), p: Promise.race([pregunta, new Promise(ok => setTimeout(() => ok(false), 1500))]) };
  }
  return _version.p;
}

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  const ext = url.pathname.split('.').pop();

  // 💲 El dólar (dolarapi) NUNCA del caché: un valor viejo cotiza mal un
  // plan canje. Ni se intercepta: va directo a la red (dolar.js guarda el
  // último bueno por su cuenta si la API se cae).
  if (url.hostname === 'dolarapi.com' || url.hostname.endsWith('.dolarapi.com')) return;

  // HTML: network-first — siempre busca la versión más nueva
  if (ext === 'html' || url.pathname.endsWith('/')) {
    _version = { t: 0, p: null };   // cada entrada a una pantalla vuelve a preguntar la versión
    mismaVersion();
    e.respondWith(
      fetch(e.request).then(res => {
        caches.open(CACHE).then(c => c.put(e.request, res.clone()));
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }

  // JS y CSS: stale-while-revalidate — sirve del caché al instante, actualiza en fondo
  // json entra acá por la tabla de modelos (vendor/tac.json): se baja una vez
  // y queda cacheada como el resto.
  // JS / CSS / JSON: PRIMERO LA RED. Antes era "lo guardado primero y se
  // actualiza atrás": después de cada deploy la app seguía mostrando el código
  // viejo hasta una o dos recargas más (Alan, 11/12: "los cambios no están").
  // Ahora se pide lo nuevo; lo guardado se usa solo si no hay internet o si
  // la red tarda más de 4 segundos (señal mala en el local), para no quedar
  // con la pantalla en blanco.
  // ⚡ Alan (30/12): "demora mucho" al entrar a la caja: eran 60 archivos
  // pedidos a la red en cada entrada, casi siempre iguales. Ahora se hace UNA
  // pregunta: ¿la versión publicada es la mía? (mismaVersion). Si es la misma,
  // salen los guardados al instante; si cambió, o no se sabe, primero la red
  // como antes. Por eso hay que subir el número de CACHE en CADA cambio.
  if (['js', 'css', 'json'].includes(ext)) {
    e.respondWith(
      caches.open(CACHE).then(async cache => {
        if (self.location && url.origin === self.location.origin) {
          const guardado = await cache.match(e.request);
          if (guardado && await mismaVersion()) return guardado;
        }
        const red = fetch(e.request).then(res => {
          if (res && res.ok) cache.put(e.request, res.clone());
          return res;
        });
        const lento = new Promise(ok => setTimeout(ok, 4000)).then(() => cache.match(e.request));
        return Promise.race([red, lento.then(c => c || red)])
          .catch(() => cache.match(e.request).then(c => c || Promise.reject(new Error('sin red ni copia'))));
      })
    );
    return;
  }

  // Todo lo demás (imágenes, fuentes, etc.): cache-first
  e.respondWith(
    caches.match(e.request).then(r => r || fetch(e.request))
  );
});

// ══════════════════════════════════════════
//  WEB PUSH — recepción + click
// ══════════════════════════════════════════
self.addEventListener('push', event => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; }
  catch { data = { title: 'Notificación', body: event.data ? event.data.text() : '' }; }

  const title = data.title || '🔔 TechPoint';
  const options = {
    body: data.body || '',
    icon: data.icon || '/icon-192.png',
    badge: data.badge || '/icon-192.png',
    tag: data.tag || undefined,
    requireInteraction: !!data.requireInteraction,
    data: { url: data.url || '/index.html', ...(data.data || {}) },
    // Vibración: el patrón por defecto es corto pero se siente en el bolsillo
    vibrate: data.vibrate || [200, 100, 200],
    timestamp: Date.now(),
  };
  // renotify vuelve a sonar/vibrar cuando una notificación reemplaza a otra con
  // el mismo tag (sin esto, la segunda entra en silencio). Chrome exige tag.
  if (data.tag && data.renotify !== false) options.renotify = true;
  if (data.image) options.image = data.image;
  if (data.actions) options.actions = data.actions;

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  // Botón "Listo" / descartar: cierra y no abre nada
  if (event.action === 'descartar') return;
  const url = (event.notification.data && event.notification.data.url) || '/index.html';
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(wins => {
      // Si hay una ventana abierta de la app, focusearla y navegar
      for (const w of wins) {
        if (w.url.includes(self.registration.scope) && 'focus' in w) {
          w.navigate(url).catch(() => {});
          return w.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});
