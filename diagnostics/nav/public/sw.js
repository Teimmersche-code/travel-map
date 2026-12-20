const cacheName = 'diag-nav-v1'

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return

  const resource = request.mode === 'navigate' ? '/index.html' : request
  event.respondWith((async () => {
    const cache = await caches.open(cacheName)
    const cached = await cache.match(resource)
    if (cached) return cached

    const response = await fetch(resource)
    if (response.ok) await cache.put(resource, response.clone())
    return response
  })())
})
