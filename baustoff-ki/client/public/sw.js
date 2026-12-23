// Service Worker: App-Gerüst zwischenspeichern (schneller Start auf dem Handy). Daten kommen immer live vom Server.
const CACHE = 'emca-v3';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon-192.png']))); });
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  if (url.pathname.startsWith('/assets/')) {
    // Gebaute Dateien sind versioniert → Cache zuerst
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return res; })));
    return;
  }
  if (e.request.mode === 'navigate') {
    // Seiten: Netz zuerst, offline die zuletzt geladene Oberfläche
    e.respondWith(fetch(e.request).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return res; }).catch(() => caches.match('/')));
  }
});
// Mitteilungen vom Server anzeigen; Antippen öffnet die passende Seite
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data.json(); } catch { /* leere Mitteilung */ }
  e.waitUntil(Promise.all([
    self.registration.showNotification(m.title || 'Emca', { body: m.text || '', icon: '/icon-192.png', badge: '/icon-192.png', data: { url: m.url || '/' } }),
    self.clients.matchAll({ type: 'window' }).then((l) => l.forEach((c) => c.postMessage('meldung'))),
  ]));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', location.origin);
  if (url.origin !== location.origin) return;
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(async (l) => {
    if (l[0]) { try { await l[0].focus(); await l[0].navigate(url.href); return; } catch { /* neues Fenster */ } }
    await self.clients.openWindow(url.href);
  }));
});
