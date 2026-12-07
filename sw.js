// Offline-Cache. Bei einem Update der App VERSION erhöhen.
const VERSION = 'essenplan-web-3';
const CDN = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js';
const FILES = [
  './', './index.html', './styles.css', './manifest.webmanifest',
  './js/app.js', './js/ui.js', './js/model.js', './js/xlsx.js', './js/importer.js', './js/engine.js',
  './js/store.js', './js/instance.js', './js/views-week.js', './js/views-other.js', './js/offers.js', './js/views-stock.js', CDN
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== VERSION).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Erst Netz (damit Updates ankommen), bei fehlendem Netz der Cache
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  // Bibliothek aus dem CDN: versionsfest, daher zuerst aus dem Cache
  if (e.request.url === CDN) {
    e.respondWith(caches.match(CDN).then(r => r || fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(CDN, copy)); }
      return res;
    })));
    return;
  }
  if (new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(res => {
        if (res.ok) { const copy = res.clone(); caches.open(VERSION).then(c => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('./index.html')))
  );
});
