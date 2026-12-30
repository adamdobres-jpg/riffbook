// Opens instantly and works offline. New versions download in the background and appear the next time you open it.
const CACHE = 'music-teachers-helper-shell';
const FILES = ['./', 'app.js', 'core.js', 'style.css', 'manifest.webmanifest', 'icon-180.png', 'icon-512.png'];
const refresh = async () => (await caches.open(CACHE)).addAll(FILES.map(f => new Request(f, { cache: 'no-cache' })));

addEventListener('install', event => event.waitUntil(refresh().then(() => skipWaiting())));
addEventListener('activate', event => event.waitUntil(clients.claim()));
addEventListener('fetch', event => {
  if (event.request.method !== 'GET' || !event.request.url.startsWith(registration.scope)) return;
  event.respondWith(caches.open(CACHE).then(cache => cache.match(event.request, { ignoreSearch: true })).then(hit => hit || fetch(event.request)));
  if (event.request.mode === 'navigate') event.waitUntil(new Promise(r => setTimeout(r, 3000)).then(refresh).catch(() => {}));
});
