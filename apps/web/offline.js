// The build supplies the cache version and the exact offline assets.
self.addEventListener('install', event => {
  event.waitUntil(caches.open(version).then(cache => cache.addAll(files)));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('focivelo-') && name !== version) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  const path = request.mode === 'navigate' ? '/index.html' : url.pathname;
  if (!files.includes(path)) return;
  event.respondWith((async () => {
    const cache = await caches.open(version);
    return await cache.match(path) ?? fetch(request);
  })());
});
