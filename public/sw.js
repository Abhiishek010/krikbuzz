const version = 'krikbuzz-BUILD'
const assets = [
  '/',
  '/app.css',
  '/app.js',
  '/manifest.webmanifest',
  '/mark.svg',
  '/192.png',
  '/512.png',
  '/in.svg',
  '/au.svg',
  '/pk.svg',
  '/nz.svg',
  '/gb-eng.svg',
  '/za.svg',
  '/lk.svg',
  '/bd.svg',
  '/stadium.webp',
  '/target.webp',
  '/inter.woff2',
  '/plus-jakarta-sans.woff2',
]
self.addEventListener('install', (e) =>
  e.waitUntil(
    caches
      .open(version)
      .then((cache) => cache.addAll(assets))
      .then(() => self.skipWaiting()),
  ),
)
self.addEventListener('activate', (e) =>
  e.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.filter((k) => k.startsWith('krikbuzz-') && k !== version).map((k) => caches.delete(k)),
        ),
      )
      .then(() => clients.claim()),
  ),
)
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (url.origin === location.origin && assets.includes(url.pathname))
    e.respondWith(fetch(e.request).catch(() => caches.match(url.pathname)))
})
self.addEventListener('push', (e) =>
  e.waitUntil(
    self.registration.showNotification('Wicket! · Krikbuzz Live', {
      body: e.data.json().body,
      icon: '/192.png',
      data: { matchId: e.data.json().matchId || 'demo' },
    }),
  ),
)
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(
    clients.openWindow('/?match=' + encodeURIComponent(e.notification.data?.matchId || 'demo')),
  )
})
