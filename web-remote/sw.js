// Service worker de AulaMovil: hace que la web del móvil se pueda instalar como
// app (Android: «Instalar aplicación»; iOS: «Añadir a pantalla de inicio»).
//  - Páginas: primero la red, así siempre se ve la última versión publicada;
//    sin cobertura, o si la red no contesta en 3 s, se abre la última copia guardada.
//  - Fuentes e iconos: desde la caché (no cambian).
//  - /api y Supabase: nunca se guardan aquí (datos vivos y privados); la web guarda
//    en la tablet, con su propia lógica (offline.js), la última lectura y lo pendiente de enviar.
//  - Avisos de la práctica (Web Push): los manda el servidor a su hora y aquí
//    se muestran aunque la app esté cerrada; al tocarlos se abre la app.
const VERSION = 'aulamovil-v14';
const ESPERA_PAGINA_MS = 3000;
// Todo lo que la app necesita para abrirse sin cobertura (dentro del coche no hay datos)
const FUENTES = ['barlow-400', 'barlow-500', 'barlow-600', 'barlow-700', 'barlow-condensed-600', 'barlow-condensed-700', 'ibm-plex-mono-500', 'ibm-plex-mono-600']
  .flatMap(f => [`/fonts/${f}-latin.woff2`, `/fonts/${f}-latin-ext.woff2`]);
const BASICOS = ['/', '/offline.js', ...['maplibre-gl.js','maplibre-gl.css','motor.js','zonas.js','zonas-sync.js','barrios.js','calles-barrios.bin','progreso.js','editor-zonas.js','zonas-movil.js','config.js','mapa.js','red-cortes.js','cortes.js','trayectos.js','ciudades.js','datos.js','interfaz.js','conduccion.js','movil.js','rutas.css'].map(f=>'/rutas/'+f+'?v=14'), '/manifest.webmanifest', '/logo.png', '/icons/icon-192.png', '/icons/maskable-192.png', '/icons/apple-touch-icon.png', ...FUENTES];

// Las URL de rutas cambian con el HTML, incluso si al abrir aún controla la página el worker anterior.
self.addEventListener('install', e => {
  // Uno a uno: si algún archivo falla, el resto se guarda igualmente
  e.waitUntil(caches.open(VERSION).then(c => Promise.all(BASICOS.map(u => c.add(u==='/' ? new Request(self.location.origin+'/',{cache:'reload'}) : u).catch(() => {})))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const url = new URL(r.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  if (r.mode === 'navigate') {
    const esApp = url.pathname === '/' || url.pathname === '/index.html';
    let guardando = null;
    const deRed = fetch(r).then(res => {
      if (res.ok && esApp) { const copia = res.clone(); guardando = caches.open(VERSION).then(c => c.put('/', copia)).catch(() => {}); }
      return res;
    });
    const guardada = () => caches.match(esApp ? '/' : r);
    if (e.waitUntil) e.waitUntil(deRed.then(() => guardando, () => {}));   // la versión nueva queda guardada aunque se abra la copia
    // Cobertura mala (la red ni contesta ni falla, p. ej. en un garaje): a los
    // ESPERA_PAGINA_MS se abre la copia guardada en vez de dejar la pantalla en blanco.
    e.respondWith(new Promise(resolver => {
      let dada = false;
      const dar = x => { if (!dada && x) { dada = true; resolver(x); } };
      const reloj = setTimeout(() => guardada().then(dar, () => {}), ESPERA_PAGINA_MS);
      deRed.then(res => { clearTimeout(reloj); dar(res); },
        () => { clearTimeout(reloj); guardada().then(x => dar(x || Response.error()), () => dar(Response.error())); });
    }));
    return;
  }

  // La lógica sin conexión: red primero (siempre la última), y sin red la copia guardada
  // El piloto cambia junto a VERSION. Una red bloqueada no debe frenar las clases.
  if (url.pathname.startsWith('/rutas/')) {
    e.respondWith(caches.open(VERSION).then(async cache => {
      const copia = await cache.match(r);
      if (copia) return copia;
      const res = await fetch(r);
      if (res.ok) await cache.put(r, res.clone()).catch(() => {});
      return res;
    }));
    return;
  }
  if (url.pathname === '/offline.js') {
    e.respondWith(fetch(r).then(res => { if (res.ok) { const copia = res.clone(); caches.open(VERSION).then(c => c.put(r, copia)); } return res; }).catch(() => caches.match(r).then(x => x || Response.error())));
    return;
  }

  if (/\.(woff2|png|svg|ico|webmanifest)$/.test(url.pathname)) {
    e.respondWith(caches.match(r).then(x => x || fetch(r).then(res => {
      if (res.ok) { const copia = res.clone(); caches.open(VERSION).then(c => c.put(r, copia)); }
      return res;
    })));
  }
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = { cuerpo: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.titulo || 'AulaMovil', {
    body: d.cuerpo || '', tag: d.etiqueta || 'aulamovil', renotify: true, requireInteraction: d.tipo !== 'prueba',
    icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', vibrate: [200, 100, 200], data: { url: '/' }
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(lista => {
    const abierta = lista.find(c => 'focus' in c);
    return abierta ? abierta.focus() : self.clients.openWindow((e.notification.data && e.notification.data.url) || '/');
  }));
});
