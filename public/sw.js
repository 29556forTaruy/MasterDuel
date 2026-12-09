// 配信元に別の設置先があっても、キャッシュの名前が重ならないようにする。
const scope = self.registration.scope
const prefix = `md-senseki-note-${encodeURIComponent(new URL(scope).pathname)}:`
const cacheName = `${prefix}__MDN_BUILD__`
const shell = new URL('./index.html', scope).href
const assets = [
  './index.html',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(assets.map((path) => new Request(new URL(path, scope), { cache: 'reload' })))),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys()
      await Promise.all(
        names.filter((name) => name.startsWith(prefix) && name !== cacheName).map((name) => caches.delete(name)),
      )
      await self.clients.claim()
    })(),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') event.waitUntil(self.skipWaiting())
})

async function navigation(request) {
  try {
    const response = await fetch(request)
    const path = new URL(request.url).pathname
    if (
      response.ok &&
      (path === new URL(scope).pathname || path === new URL(shell).pathname) &&
      response.url.startsWith(scope)
    ) {
      const copy = response.clone()
      await caches
        .open(cacheName)
        .then((cache) => cache.put(shell, copy))
        .catch(() => {
          // 容量に空きがない場合にもオンラインの応答を返す。
        })
    }
    if (response.status < 500) return response
    return (await caches.match(shell, { cacheName })) ?? response
  } catch {
    return (await caches.match(shell, { cacheName })) ?? Response.error()
  }
}

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return
  if (request.mode === 'navigate') {
    event.respondWith(navigation(request))
    return
  }

  const stored = caches.open(cacheName)
  const fresh = fetch(request)
  event.waitUntil(
    fresh
      .then(async (response) => {
        if (response.ok && response.url.startsWith(scope) && response.status !== 206) {
          const copy = response.clone()
          await (await stored).put(request, copy)
        }
      })
      .catch(() => {
        // オフライン中や容量不足の時は、前に保存したファイルを使う。
      }),
  )
  event.respondWith(stored.then((cache) => cache.match(request)).then((cached) => cached ?? fresh))
})
