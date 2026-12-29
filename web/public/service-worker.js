const OFFLINE_CACHE = 'mtaa-offline-shell-v1'
const OFFLINE_SAVED_PAGE = '/mtaa-offline-saved.html'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(OFFLINE_CACHE)
      .then((cache) => cache.add(OFFLINE_SAVED_PAGE))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return

  if (request.mode === 'navigate' && url.pathname === '/saved') {
    event.respondWith(
      fetch(request).catch(async () => (
        await caches.match(OFFLINE_SAVED_PAGE)
        ?? Response.error()
      ))
    )
    return
  }
})
