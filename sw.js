// Offline support. The app shell is cached on install and refreshed in the background.
// Pyodide (vendor/) is pinned to a version, so it is fetched once, on first use, and then
// always served from the cache: about 13 MB that never downloads twice.
const CACHE = 'receipts-v10';
const RUNTIME = 'receipts-pyodide-314.0.8';
const PY = ['__init__', '_unicode', 'times', 'fmt', 'parse', 'stats', 'sample', 'web'].map(m => `receipts/${m}.py`);
const FILES = ['./', 'index.html', 'css/app.css', 'js/theme.js', 'js/app.js', 'js/engine.js', 'js/engine-worker.js',
  'js/charts.js', 'js/card.js', 'icon.svg', 'icon-192.png', 'icon-512.png', 'manifest.webmanifest', ...PY];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE && k !== RUNTIME).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.includes('/vendor/')) {
    e.respondWith(caches.open(RUNTIME).then(async c => {
      const hit = await c.match(e.request, { ignoreSearch: true });
      if (hit) return hit;
      const r = await fetch(e.request);
      if (r.ok) c.put(e.request, r.clone());
      return r;
    }));
    return;
  }
  e.respondWith(caches.open(CACHE).then(async c => {
    const hit = await c.match(e.request, { ignoreSearch: true });
    const fresh = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; }).catch(() => hit);
    return hit || fresh;
  }));
});
