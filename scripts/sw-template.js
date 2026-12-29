// Généré à la compilation. Ne gère que les fichiers de l'application : les données restent dans IndexedDB.
const CACHE = 'pulse-__VERSION__';
const FILES = __FILES__;
self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('pulse-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  const cached = () => caches.match(request, { ignoreSearch: true, ignoreVary: true });
  // la page elle-même vient du réseau : un rechargement donne toujours la dernière version ; hors connexion ou réseau lent, le cache
  if (request.mode === 'navigate') {
    const fresh = fetch(request, { signal: AbortSignal.timeout(4000), cache: 'no-cache' }).then((r) => (r.ok ? r : Promise.reject(r)));
    event.respondWith(fresh.catch(() => cached().then((hit) => hit || caches.match('./'))));
    return;
  }
  event.respondWith(cached().then((hit) => hit || fetch(request).catch(() => Response.error())));
});
self.addEventListener('push', (event) => {
  const data = event.data ? event.data.json() : {};
  event.waitUntil(self.registration.showNotification(data.title || 'PULSE', { body: data.body || '', icon: './icons/icon-192.png', data: { url: data.url || './' } }));
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(self.clients.openWindow(new URL(event.notification.data.url, self.registration.scope).href));
});
