/* The release builder replaces the revision using the public file checksums. */
const SHELL = 'husban-shell-1b6baed933';
const QURAN = 'husban-quran-v1';
const IMAGES = 'husban-img-v1';
const scope = new URL(self.registration.scope);
const shellFiles = ['./', './manual.html', './icons/husban-icon.png', './icons/husban-splash-logo.svg']
  .map(path => new URL(path, scope).href);

self.addEventListener('install', event => event.waitUntil((async () => {
  const cache = await caches.open(SHELL);
  await cache.addAll(shellFiles.map(url => new Request(url, { cache: 'reload' })));
  // index.html loads its CSS/JS from assets/ (versioned URLs); precache those so the app opens offline.
  // The Ask data file is large and only needed on the Ask page, so it stays runtime-only.
  const html = await (await cache.match(shellFiles[0])).text();
  const assetUrls = [...html.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map(m => m[1])
    .filter(p => !p.startsWith('assets/ask-data.json'))
    .map(p => new URL(p, scope).href);
  // assets/qva.js reads its own ?v= to fetch assets/qva-data.json, so precache the data file at the same version.
  const qva = assetUrls.find(u => /assets\/qva\.js\?v=/.test(u));
  if (qva) assetUrls.push(new URL('assets/qva-data.json?v=' + qva.split('?v=')[1], scope).href);
  await cache.addAll(assetUrls.map(url => new Request(url, { cache: 'reload' })));
  // The stylesheets reference their fonts and images with relative url(...) paths; cache those as well.
  const cssFiles = [];
  for (const url of assetUrls.filter(u => /\.css(\?|$)/.test(u))) {
    const css = await (await cache.match(url)).text();
    for (const m of css.matchAll(/url\(["']?([^"')#][^"')]*)["']?\)/g)) {
      if (!/^(data:|https?:)/.test(m[1])) cssFiles.push(new URL(m[1], url).href);
    }
  }
  await cache.addAll([...new Set(cssFiles)].map(url => new Request(url, { cache: 'reload' })));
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
    } else if (/^quran\/[0-9a-f]{16}\/(?:(?:if|az|l)?\d+|search|study|qtopics|qtreqs)\.json$/.test(path)) {
      event.respondWith(cacheFirst(request, QURAN));
    } else if (url.href === shellFiles[2] || url.href === shellFiles[3] || path.startsWith('assets/')) {
      // assets/ files carry a content hash in their URL (tools/stamp_assets.py), so a cached copy is never stale.
      event.respondWith(cacheFirst(request, SHELL));
    }
  } else if (request.destination === 'image' &&
    (url.hostname === 'miracles-of-quran.com' || url.hostname.endsWith('.miracles-of-quran.com'))) {
    event.respondWith(cacheFirst(request, IMAGES).catch(() => Response.error()));
  }
});

self.addEventListener('push', event => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { b: event.data ? event.data.text() : '' }; }
  const icon = new URL('./icons/husban-icon.png', scope).href;
  event.waitUntil((async () => {
    // Scheduled reminders (they carry a tag) are rung by the open app itself, so skip them while it is on screen.
    if (d.g) { try { const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true }); if (all.some(c => c.visibilityState === 'visible')) return; } catch { /* show it */ } }
    const o = { body: d.b || '', icon, badge: icon, lang: 'bn', data: { u: d.u || '' } };
    if (d.g) o.tag = d.g;
    await self.registration.showNotification(d.t || 'হুসবান', o);
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  let target = scope.href;
  try { const u = new URL((event.notification.data && event.notification.data.u) || '', scope); if (u.origin === scope.origin) target = u.href; } catch { /* keep the app address */ }
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (c.url.startsWith(scope.origin) && 'focus' in c) { try { await c.focus(); if ('navigate' in c && target !== scope.href) await c.navigate(target); } catch { /* ignore */ } return; }
    }
    await self.clients.openWindow(target);
  })());
});
