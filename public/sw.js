/* Офлайн-оболочка: интерфейс и вся база рецептов доступны без сети.
 * Чат и генерация рецепта обращаются к серверу только когда он есть. */
const CACHE = 'retseptura-shell-v10';
const SHELL = [
  '/', '/index.html', '/styles.css', '/app.js', '/products.js', '/icons.js', '/data.js',
  '/icon.svg', '/icon.png', '/icon-192.png', '/icon-512.png', '/manifest.webmanifest',
  '/vendor/fontawesome/all.min.css',
  '/vendor/webfonts/fa-solid-900.woff2',
  '/vendor/webfonts/fa-regular-400.woff2',
];
const DATA = [
  '/data/meta.json',
  '/data/cards.json',
  '/data/recipes-pan.json',
  '/data/recipes-airfryer.json',
  '/data/recipes-pot.json',
  '/data/recipes-multicooker.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      await cache.addAll(SHELL);
      await Promise.all(DATA.map((url) => cache.add(url).catch(() => {})));
      await self.skipWaiting();
    })
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.pathname.startsWith('/api/')) return;
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/data/')) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request).then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      }))
    );
    return;
  }

  event.respondWith(
    fetch(event.request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(event.request, copy));
      return response;
    }).catch(() => caches.match(event.request).then((cached) => cached || caches.match('/index.html')))
  );
});
