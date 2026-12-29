// Cleanup Service Worker: removes legacy asset caches and unregisters itself
// so Vite content-hashed /assets/* rely solely on standard HTTP immutable caching.

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.resolve()
      .then(() => caches.keys())
      .then((keys) =>
        Promise.allSettled(
          keys
            .filter((key) => key.startsWith('emtiaz-assets-'))
            .map((key) => caches.delete(key)),
        ),
      )
      .catch(() => {})
      .then(() => self.clients.claim())
      .catch(() => {})
      .then(() => self.registration.unregister())
      .catch(() => {}),
  );
});
