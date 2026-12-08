/* Husban: keep science-article thumbnails on the device after the first load */
const C = 'husban-img-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET' || r.destination !== 'image' || r.url.indexOf('miracles-of-quran.com') < 0) return;
  e.respondWith(caches.open(C).then(async c => {
    const hit = await c.match(r.url); if (hit) return hit;
    try { const res = await fetch(r); if (res && (res.ok || res.type === 'opaque')) c.put(r.url, res.clone()); return res; }
    catch (err) { return Response.error(); }
  }));
});
