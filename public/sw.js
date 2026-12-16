/*
 * Joey service worker.
 *
 * - Offline: the app shell is cached. Requests go to the network first and fall back to the
 *   cache, so a deploy is picked up on the next visit and the app still opens offline.
 *   API calls are never cached.
 * - Notifications: shows push reminders and focuses the app when one is clicked.
 *
 * The build replaces the version below, so each deploy gets a fresh cache. The new worker
 * takes over at once (skipWaiting + clients.claim) and deletes every older cache, including the
 * "step-up-*" ones from before the Joey name. Only Cache Storage is cleared: the person's data
 * lives in localStorage ("clareza.*"), which a service worker cannot see or delete.
 */
const VERSION = '%VERSION%';
const CACHE = `joey4-${VERSION}`;
/** Bumped by hand when the icons change, so phones fetch the new ones (same value as index.html). */
const ICONS = '?v=joey4';
const SHELL = [
  '/',
  '/index.html',
  '/app.js',
  '/app.css',
  '/theme.js',
  '/cloud-client.js',
  `/favicon.svg${ICONS}`,
  `/manifest.webmanifest${ICONS}`,
  `/icons/icon-192.png${ICONS}`,
  '/elio/elio.webp',
  '/privacidade.html',
  '/termos.html',
];
const FONT_HOSTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      // "reload": fill the new cache from the network, never from the browser's HTTP cache.
      .then((cache) => cache.addAll(SHELL.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

/** The manifest (name and icons of the installed app) is always revalidated with the server. */
const FRESH = (url) => url.pathname.endsWith('.webmanifest');

async function networkFirst(request, fallback) {
  const cache = await caches.open(CACHE);
  try {
    // Pages are served with "max-age=0, must-revalidate" (vercel.json), so they are always checked too.
    const response = FRESH(new URL(request.url))
      ? await fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' })
      : await fetch(request);
    if (response.ok) cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = (await cache.match(request, { ignoreSearch: true })) || (fallback && (await cache.match(fallback)));
    if (cached) return cached;
    throw error;
  }
}

/** Fonts rarely change: serve from cache and refresh in the background. */
async function staleWhileRevalidate(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  const network = fetch(request)
    .then((response) => {
      if (response.ok || response.type === 'opaque') cache.put(request, response.clone());
      return response;
    })
    .catch(() => cached);
  return cached || network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (FONT_HOSTS.includes(url.hostname)) return event.respondWith(staleWhileRevalidate(request));
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (request.mode === 'navigate') return event.respondWith(networkFirst(request, '/index.html'));
  event.respondWith(networkFirst(request));
});

// ——— Notifications ———

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { title: 'Joey', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || 'Joey', {
      body: data.body || '',
      tag: data.tag,
      icon: `/icons/icon-192.png${ICONS}`,
      badge: `/favicon.svg${ICONS}`,
      data: { taskId: data.taskId || '' },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const taskId = event.notification.data?.taskId || '';
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const client = windows.find((c) => new URL(c.url).origin === self.location.origin);
      if (client) {
        await client.focus();
        client.postMessage({ type: 'open-task', taskId });
      } else await self.clients.openWindow('/#today');
    })(),
  );
});
