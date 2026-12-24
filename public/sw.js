/* PocketStudio service worker: the app opens offline after one visit.
   Hashed build assets are cache-first, vendor files stale-while-revalidate, pages network-first. API calls are never cached. */
const CACHE = 'pf-v4';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/icons/icon.svg']).catch(() => {}))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const immutable = url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/vendor/') || url.pathname.startsWith('/icons/');
  if (immutable) {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req);
      if (hit && url.pathname.startsWith('/_next/static/')) return hit;          // hashed: never changes
      const fresh = fetch(req).then((res) => { if (res.ok && res.status === 200) c.put(req, res.clone()); return res; });
      if (!hit) return fresh;
      fresh.catch(() => {});                                                  // refresh vendor/icons in the background
      return hit;
    }));
  } else if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('/', copy)); return res; }).catch(() => caches.match('/')));
  }
});
