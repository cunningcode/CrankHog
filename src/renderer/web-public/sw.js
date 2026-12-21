// CrankHog's service worker: the app opens with no signal (a pain cave in the
// garage with no Wi-Fi is the normal case). Pages are network-first, falling
// back to the cached copy; the hashed build assets are cache-first, because a
// file with a hash in its name never changes. Nothing else is cached here, and
// no ride data ever passes through here (rides live in IndexedDB). The page keeps
// Operation Hoarfrost's footage in caches of its own (crankhog-footage-*), which
// an update leaves alone.
const CACHE = 'crankhog-v1'
const SHELL = ['./', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png']

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && !k.startsWith('crankhog-footage-')).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // the app itself: fresh when online, the last copy when not
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone()
          caches.open(CACHE).then((c) => c.put('./', copy))
          return res
        })
        .catch(() => caches.match('./').then((hit) => hit ?? Response.error())),
    )
    return
  }

  // hashed assets and icons: from the cache once seen
  if (url.pathname.includes('/assets/') || url.pathname.includes('/icons/') || url.pathname.endsWith('.webmanifest')) {
    event.respondWith(
      caches.match(req).then(
        (hit) =>
          hit ??
          fetch(req).then((res) => {
            if (res.ok) {
              const copy = res.clone()
              caches.open(CACHE).then((c) => c.put(req, copy))
            }
            return res
          }),
      ),
    )
  }
})

// A friend started riding, or the rider's own morning check-in (the texts
// function, Web Push): the note, and the friend's profile, or Home, when it's
// tapped. Only a path to one of the app's own
// pages is ever opened.
self.addEventListener('push', (event) => {
  let note
  try {
    note = event.data ? event.data.json() : null
  } catch {
    note = null
  }
  // a push must always show something, or the browser shows its own note instead
  if (!note || typeof note !== 'object') note = {}
  const title = typeof note.title === 'string' && note.title ? note.title : 'A friend just started riding'
  event.waitUntil(
    self.registration.showNotification(title, {
      body: typeof note.body === 'string' ? note.body : 'Open CrankHog to ride along or watch.',
      tag: typeof note.tag === 'string' ? note.tag : undefined,
      icon: 'icons/icon-192.png',
      data: { path: typeof note.path === 'string' && /^\/(community\/rider\/[0-9a-f-]{36})?$/.test(note.path) ? note.path : '/community' },
    }),
  )
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const url = new URL(`./#${event.notification.data?.path ?? '/community'}`, self.registration.scope).href
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => {
      const here = open.find((c) => c.url.startsWith(self.registration.scope))
      if (here) return here.focus().then(() => here.navigate(url))
      return self.clients.openWindow(url)
    }),
  )
})
