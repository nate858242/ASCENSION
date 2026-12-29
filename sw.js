// Versioned shell, user-confirmed updates. Snapshot validation and persistence
// belong to the app. Never intercept SoundCloud or another project's requests.
const PREFIX = 'ascension-theyfwnate-shell-'
const NAME = PREFIX + '3.0.0'
const files = [
  './',
  './index.html',
  './app.css',
  './app.js',
  './ui.js',
  './local.js',
  './tracker.js',
  './icons.js',
  './manifest.webmanifest',
  './assets/mark.svg',
  './assets/icon-180.png',
  './assets/icon-192.png',
  './assets/icon-512.png',
  './assets/manrope.woff2',
  './assets/space-grotesk.woff2',
  './assets/ridge.webp',
]
const urls = files.map((f) => new URL(f, self.registration.scope).href)
self.addEventListener('install', (event) =>
  event.waitUntil(
    caches.open(NAME).then((cache) => cache.addAll(urls.map((url) => new Request(url, { cache: 'reload' })))),
  ),
)
self.addEventListener('message', (event) => {
  if (event.data === 'activate') event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      await Promise.all(
        (await caches.keys()).filter((k) => k.startsWith(PREFIX) && k !== NAME).map((k) => caches.delete(k)),
      )
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url)
  url.search = ''
  url.hash = ''
  if (event.request.method !== 'GET' || !urls.includes(url.href)) return
  event.respondWith(
    caches
      .open(NAME)
      .then((cache) => cache.match(url.href))
      .then((hit) => hit || fetch(event.request)),
  )
})
