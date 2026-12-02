/* Edzés webapp – offline működés. Az oldal hálózatról jön, ha van net (belépés, friss változat), különben a mentett példány;
   a fájlok (app.js, app.css, gyakorlatlista, ikonok) a gyorsítótárból azonnal, a háttérben frissítve. A szinkron (wp-json) soha nem gyorsítótárazott. */
const CACHE = 'edzes-__VER__';
const SHELL = ['/edzes/', '/edzes/app-js', '/edzes/app-css', '/edzes/exercises.json', '/edzes/icon-192', '/edzes/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(SHELL.map((u) => fetch(u, { credentials: 'include' }).then((r) => r.ok && !r.redirected ? c.put(u, r) : null).catch(() => null)))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('edzes-') && k !== CACHE && k !== 'edzes-gif').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  /* gyakorlatanimációk (másik címről): egyszer letöltve a telefonon maradnak, offline is */
  /* + a felismerő (TensorFlow.js és a MobileNet-modell) – egyszer letöltve offline is */
  if (e.request.method === 'GET' && ((u.hostname === 'raw.githubusercontent.com' && u.pathname.endsWith('.gif')) || u.hostname === 'cdn.jsdelivr.net' || (u.hostname === 'storage.googleapis.com' && u.pathname.startsWith('/tfjs-models/')))) {
    e.respondWith(caches.open('edzes-gif').then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok || r.type === 'opaque') c.put(e.request, r.clone()); return r; }))));
    return;
  }
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith('/edzes/') || u.pathname === '/edzes/nonce' || u.pathname === '/edzes/sw') return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).then((r) => {
      if (r.ok && !r.redirected) { const c = r.clone(); caches.open(CACHE).then((x) => x.put('/edzes/', c)); }
      return r;
    }).catch(() => caches.match('/edzes/')));
    return;
  }
  /* a ?v= a változat: új változatnál a hálózatról jön; offline a bármely mentett változat */
  e.respondWith(caches.open(CACHE).then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((r) => { if (r.ok) c.put(e.request, r.clone()); return r; })
    .catch(() => c.match(e.request, { ignoreSearch: true })))));
});

/* pihenő vége: tartalom nélküli push → a szöveg a szerverről */
self.addEventListener('push', (e) => {
  e.waitUntil(fetch('/edzes/push-msg', { credentials: 'include', cache: 'no-store' }).then((r) => r.json()).catch(() => ({}))
    .then((m) => self.registration.showNotification(m.title || 'Lejárt a pihenő', { body: m.body || '', tag: 'edzes-rest', renotify: true, silent: false, requireInteraction: false, icon: '/edzes/icon-192', badge: '/edzes/icon-192' })));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((l) => { const c = l.find((x) => x.url.includes('/edzes/')); return c ? c.focus() : self.clients.openWindow('/edzes/'); }));
});
