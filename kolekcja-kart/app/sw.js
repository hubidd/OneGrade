const CACHE = 'karty-v6';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  const put = r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; };
  // czytnik (duże, niezmienne pliki) z pamięci; reszta z sieci, a bez internetu z pamięci
  e.respondWith(url.pathname.includes('/vendor/')
    ? caches.match(e.request).then(hit => hit || fetch(e.request).then(put))
    : fetch(e.request.url, { cache: 'no-cache' }).then(put).catch(() => caches.match(e.request)));
});
