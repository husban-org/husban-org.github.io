/* The release builder replaces the revision using the public file checksums. */
const SHELL = 'husban-shell-446ae4783b7d154f';
const QURAN = 'husban-quran-v1';
const IMAGES = 'husban-img-v1';
const scope = new URL(self.registration.scope);
const shellFiles = ['./', './manual.html', './icons/husban-icon.png']
  .map(path => new URL(path, scope).href);

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(SHELL);
  await cache.addAll(shellFiles.map(url => new Request(url, { cache: 'reload' })));
  await self.skipWaiting();
})()));

self.addEventListener('activate', event => event.waitUntil((async () => {
  await Promise.all((await caches.keys())
    .filter(key => key.startsWith('husban-shell-') && key !== SHELL)
    .map(key => caches.delete(key)));
  await self.clients.claim();
})()));

async function cacheFirst(request, key) {
  const cache = await caches.open(key);
  const hit = await cache.match(request);
  if (hit) return hit;
  const response = await fetch(request);
  if (response.ok || response.type === 'opaque') {
    try { await cache.put(request, response.clone()); } catch { /* Still serve the response. */ }
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin === scope.origin && url.pathname.startsWith(scope.pathname)) {
    const path = url.pathname.slice(scope.pathname.length);
    if (request.mode === 'navigate' && ['', 'index.html', 'manual.html'].includes(path)) {
      const fallback = path === 'manual.html' ? shellFiles[1] : shellFiles[0];
      event.respondWith(fetch(request).catch(async () =>
        (await (await caches.open(SHELL)).match(fallback)) || Response.error()));
    } else if (/^quran\/[0-9a-f]{16}\/(?:(?:if|az|l)?\d+|search|study)\.json$/.test(path)) {
      event.respondWith(cacheFirst(request, QURAN));
    } else if (url.href === shellFiles[2]) {
      event.respondWith(cacheFirst(request, SHELL));
    }
  } else if (request.destination === 'image' &&
    (url.hostname === 'miracles-of-quran.com' || url.hostname.endsWith('.miracles-of-quran.com'))) {
    event.respondWith(cacheFirst(request, IMAGES).catch(() => Response.error()));
  }
});
