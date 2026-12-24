/* PocketStudio service worker: the app opens offline after one visit.
   The page registers /sw.js?v=<deployment>, so every deployment gets its own cache and never runs new code with old
   compilers or emulators. Build assets, vendor files and icons are cache-first; pages are network-first.
   The previous deployment's cache is kept as a fallback for when there is no connection. API calls are never cached. */
const CACHE = 'pf-' + (new URL(location.href).searchParams.get('v') || 'dev');
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/icons/icon.svg']).catch(() => {}))); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).slice(0, -1).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;
  const hashed = url.pathname.startsWith('/_next/static/');
  if (hashed || url.pathname.startsWith('/vendor/') || url.pathname.startsWith('/icons/')) {
    e.respondWith(caches.open(CACHE).then(async (c) => {
      const hit = await c.match(req); if (hit) return hit;
      try {
        // Names in /vendor/ do not change between deployments: ask the server once per deployment (a 304 when nothing changed).
        const res = await fetch(req, hashed ? undefined : { cache: 'no-cache' });
        if (res.status === 200) { const copy = res.clone(); e.waitUntil(c.put(req, copy).catch(() => {})); }   // no room left: still works online
        return res;
      } catch (err) { const old = await caches.match(req); if (old) return old; throw err; }
    }));
  } else if (req.mode === 'navigate') {
    e.respondWith(fetch(req).then((res) => { if (res.ok && url.pathname === '/') { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put('/', copy)).catch(() => {})); } return res; }).catch(async () => (await (await caches.open(CACHE)).match('/')) || (await caches.match('/')) || Response.error()));
  }
});
