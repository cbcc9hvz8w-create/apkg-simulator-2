const BUILD_HASH = "817bd6ea9144d4d5";
const BUILD_FILES = ["assets/import-worker-CtveeXLv.js","assets/index-9w6xADiI.css","assets/index-CNqutnBX.js","assets/sqlite3-1OfyVWLO.wasm","assets/sqlite3-opfs-async-proxy-DZfWh9lZ.js","icons/apple-touch-icon.png","icons/icon-192.png","icons/icon-512.png","index.html","manifest.webmanifest"];
const SCOPE = self.registration.scope;
const CACHE_PREFIX = `apkg-next:${SCOPE}:`;
const CACHE = CACHE_PREFIX + BUILD_HASH;
const SHELL = new URL('index.html', SCOPE).href;
const ASSETS = new Set(BUILD_FILES.map(name => new URL(name, SCOPE).href));

self.addEventListener('install', event => {
  const requests = Array.from(ASSETS, url => new Request(url, { cache: 'reload' }));
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(requests)));
});

self.addEventListener('message', event => {
  if (event.data === 'APPLY_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(SCOPE)) return;
  if (request.mode === 'navigate') {
    const path = new URL(request.url).pathname;
    if (![new URL(SCOPE).pathname, new URL(SHELL).pathname].includes(path)) return;
    event.respondWith(caches.open(CACHE).then(async cache => await cache.match(SHELL) ?? fetch(request)));
  } else if (ASSETS.has(request.url)) {
    event.respondWith(caches.open(CACHE).then(async cache => await cache.match(request) ?? fetch(request)));
  }
});
