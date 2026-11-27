/* Офлайн-оболочка приложения. Рецепты и чат всегда берутся с сервера. */
const CACHE = 'retseptura-shell-v1';
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/products.js',
  '/icon.svg', '/icon.png', '/manifest.webmanifest',
  '/vendor/fontawesome/all.min.css',
  '/vendor/webfonts/fa-solid-900.woff2',
  '/vendor/webfonts/fa-regular-400.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (url.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      return response;
    }).catch(() => caches.match(event.request).then((cached) => cached || caches.match('/index.html')))
  );
});
