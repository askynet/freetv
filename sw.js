// Offline shell + stale-while-revalidate cache for the iptv-org API files.
const SHELL = 'freetv-shell-v4', DATA = 'freetv-data-v1';
const FILES = ['./', 'index.html', 'style.css', 'app.js', 'ads-config.js', 'icon.svg', 'manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  if (url.hostname === 'iptv-org.github.io' && url.pathname.startsWith('/api/')) {
    e.respondWith(caches.open(DATA).then(async c => {
      const hit = await c.match(e.request);
      const net = fetch(e.request).then(r => { if (r.ok) c.put(e.request, r.clone()); return r; });
      return hit || net;
    }));
  } else if (url.origin === location.origin) {
    // network first for the app itself so updates show up, cache as fallback
    e.respondWith(fetch(e.request).then(r => {
      const copy = r.clone(); caches.open(SHELL).then(c => c.put(e.request, copy)); return r;
    }).catch(() => caches.match(e.request)));
  }
});
