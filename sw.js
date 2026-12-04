const cacheName = 'moj-plan-shell-v16';
const assets = ['./', './index.html', './main.js', './schedule.txt', './manifest.webmanifest',
  './icon-180.png', './icon-192.png', './icon-512.png'];
const urls = new Set(assets.map(path => new URL(path, self.registration.scope).href));
self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(assets)));
});
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('moj-plan-shell-') && name !== cacheName) await caches.delete(name);
    }
    await self.clients.claim();
  })());
});
self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !urls.has(request.url)) return;
  event.respondWith((async () => {
    const cache = await caches.open(cacheName);
    try {
      const response = await fetch(request, {cache:'no-cache'});
      if (response.ok && !response.redirected && !response.url.includes('/auth/')) {
        await cache.put(request, response.clone());
      } else if (response.status === 401 || response.status === 403 || response.status >= 500 || response.redirected) {
        return await cache.match(request) || response;
      }
      return response;
    } catch (error) {
      const cached = await cache.match(request);
      if (cached) return cached;
      throw error;
    }
  })());
});
