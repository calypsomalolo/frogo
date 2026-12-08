/// <reference lib="webworker" />
declare const self: ServiceWorkerGlobalScope;

const CACHE_NAME = 'calypso-va-v1';

// App shell resources to pre-cache on install
const PRECACHE_URLS = [
  '/',
  '/index.html',
];

// ─────────────────────────────────────────────
// Install — pre-cache the app shell
// ─────────────────────────────────────────────
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_URLS).catch(() => {
        // Silently ignore if shell URLs aren't available (CDN-served apps)
      });
    }).then(() => self.skipWaiting())
  );
});

// ─────────────────────────────────────────────
// Activate — remove old caches
// ─────────────────────────────────────────────
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

// ─────────────────────────────────────────────
// Fetch — network-first for API/agent calls,
//         cache-first for static assets
// ─────────────────────────────────────────────
self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Always go network-first for API, agent chat, and cross-origin requests
  const isAPI =
    url.pathname.startsWith('/api/') ||
    url.pathname.includes('/agents/') ||
    url.pathname.includes('/conversations/') ||
    url.pathname.includes('/chat') ||
    event.request.url.includes('taskade.com/api') ||
    event.request.url.includes('taskade.com/a/');

  if (isAPI || event.request.method !== 'GET') {
    // Network only — never cache API/streaming responses
    event.respondWith(fetch(event.request));
    return;
  }

  // For navigations (HTML), use network-first then fall back to cached shell
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request)
        .then((response) => {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
          return response;
        })
        .catch(async () => {
          const cached = await caches.match(event.request);
          if (cached) return cached;
          // Last resort: return cached root
          const root = await caches.match('/');
          return root ?? new Response('Offline — please reload when connected.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        })
    );
    return;
  }

  // Static assets (JS, CSS, fonts, images) — cache-first, update in background
  event.respondWith(
    caches.match(event.request).then((cached) => {
      const networkFetch = fetch(event.request).then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return response;
      });

      return cached ?? networkFetch;
    })
  );
});
