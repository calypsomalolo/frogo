/**
 * PWA utilities — Service Worker registration + Web App Manifest injection
 */
import { ICON_CDN_URL } from './icon-generator';

// ─────────────────────────────────────────────
// Web App Manifest (injected dynamically)
// ─────────────────────────────────────────────

// Official Calypso Pirate Frogo logo from the CDN — used for all icon sizes
function getIcon(_size: 192 | 512): string {
  return ICON_CDN_URL;
}

function injectManifest() {
  if (document.querySelector('link[rel="manifest"]')) return;

  const manifest = {
    name: 'Calypso Safety Portal',
    short_name: 'Calypso',
    description: 'Instant answers about safety, emergency procedures, and vessel information for Calypso, Quicksilver, and Malolo.',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#0a1628',
    theme_color: '#0ea5e9',
    lang: 'en',
    icons: [
      {
        src: getIcon(192),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: getIcon(192),
        sizes: '192x192',
        type: 'image/png',
        purpose: 'maskable',
      },
      {
        src: getIcon(512),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: getIcon(512),
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    categories: ['productivity', 'utilities', 'travel'],
    shortcuts: [
      {
        name: 'Emergency Procedures',
        short_name: 'Emergency',
        description: 'Quick access to emergency protocols',
        url: '/?tab=emergency',
        icons: [{ src: getIcon(192), sizes: '192x192' }],
      },
      {
        name: 'Safety Info',
        short_name: 'Safety',
        description: 'Vessel safety information',
        url: '/?tab=safety',
        icons: [{ src: getIcon(192), sizes: '192x192' }],
      },
    ],
  };

  const json = JSON.stringify(manifest);
  const url = typeof URL.createObjectURL === 'function'
    ? URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    : `data:application/json,${encodeURIComponent(json)}`;

  const link = document.createElement('link');
  link.rel = 'manifest';
  link.href = url;
  document.head.appendChild(link);

  // Viewport — critical for proper iPhone display
  if (!document.querySelector('meta[name="viewport"]')) {
    const viewport = document.createElement('meta');
    viewport.name = 'viewport';
    viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
    document.head.appendChild(viewport);
  }

  // Theme color meta tag
  if (!document.querySelector('meta[name="theme-color"]')) {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#0a1628';
    document.head.appendChild(meta);
  }

  // Apple-specific meta tags for fullscreen PWA on iPhone
  const appleTags: [string, string][] = [
    ['apple-mobile-web-app-capable', 'yes'],
    ['apple-mobile-web-app-status-bar-style', 'black-translucent'],
    ['apple-mobile-web-app-title', 'Calypso'],
    ['format-detection', 'telephone=no'],
  ];
  for (const [name, content] of appleTags) {
    if (!document.querySelector(`meta[name="${name}"]`)) {
      const meta = document.createElement('meta');
      meta.name = name;
      meta.content = content;
      document.head.appendChild(meta);
    }
  }

  // Apple touch icon — the official Calypso Pirate Frogo logo
  const touchIconSizes = ['180x180', '167x167', '152x152', '120x120'];
  for (const size of touchIconSizes) {
    if (!document.querySelector(`link[rel="apple-touch-icon"][sizes="${size}"]`)) {
      const iconLink = document.createElement('link');
      iconLink.rel = 'apple-touch-icon';
      iconLink.setAttribute('sizes', size);
      iconLink.href = ICON_CDN_URL;
      document.head.appendChild(iconLink);
    }
  }

  // Default apple-touch-icon (no sizes attr — Safari fallback)
  if (!document.querySelector('link[rel="apple-touch-icon"]:not([sizes])')) {
    const iconLink = document.createElement('link');
    iconLink.rel = 'apple-touch-icon';
    iconLink.href = ICON_CDN_URL;
    document.head.appendChild(iconLink);
  }

  // Apple splash screens — makes the loading experience native-feeling
  injectAppleSplashScreens();
}

// ─────────────────────────────────────────────
// Apple Splash Screens
// Gives a native loading experience on iPhone
// ─────────────────────────────────────────────
function injectAppleSplashScreens() {
  // Common iPhone screen sizes (device-width x device-height @ scale)
  const splashScreens = [
    { width: 1290, height: 2796, ratio: 3 }, // iPhone 14 Pro Max
    { width: 1179, height: 2556, ratio: 3 }, // iPhone 14 Pro
    { width: 1284, height: 2778, ratio: 3 }, // iPhone 12/13 Pro Max
    { width: 1170, height: 2532, ratio: 3 }, // iPhone 12/13/14
    { width: 1125, height: 2436, ratio: 3 }, // iPhone X/XS/11 Pro
    { width: 828,  height: 1792, ratio: 2 }, // iPhone XR/11
    { width: 750,  height: 1334, ratio: 2 }, // iPhone 8/SE
  ];

  // Load the Calypso logo image asynchronously, then draw splash screens
  const splashImg = new Image();
  splashImg.crossOrigin = 'anonymous';
  splashImg.src = ICON_CDN_URL;

  splashImg.onload = () => {
    for (const { width, height, ratio } of splashScreens) {
      const mq = `(device-width: ${width / ratio}px) and (device-height: ${height / ratio}px) and (-webkit-device-pixel-ratio: ${ratio}) and (orientation: portrait)`;
      if (document.querySelector(`link[media="${mq}"]`)) continue;

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      // Navy ocean background
      const bg = ctx.createLinearGradient(0, 0, width, height);
      bg.addColorStop(0, '#0a1628');
      bg.addColorStop(1, '#0e3d6e');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Centred logo — 180px logical, scaled by ratio
      const iconSize = Math.round(180 * ratio);
      const iconX = Math.round((width - iconSize) / 2);
      const iconY = Math.round(height * 0.36);
      ctx.drawImage(splashImg, iconX, iconY, iconSize, iconSize);

      // Subtitle beneath
      ctx.fillStyle = '#7dd3fc';
      ctx.font = `${Math.round(22 * ratio)}px -apple-system, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('Safety Portal', width / 2, iconY + iconSize + Math.round(40 * ratio));

      const splashUrl = canvas.toDataURL('image/png');
      const link = document.createElement('link');
      link.rel = 'apple-touch-startup-image';
      link.href = splashUrl;
      link.media = mq;
      document.head.appendChild(link);
    }
  };
}

// ─────────────────────────────────────────────
// Service Worker registration
// ─────────────────────────────────────────────
export async function registerServiceWorker(): Promise<void> {
  if (!('serviceWorker' in navigator)) {
    console.info('[PWA] Service Workers not supported in this browser.');
    return;
  }

  try {
    // Inline the SW as a blob URL so we don't need a physical /sw.js file
    const swCode = await getServiceWorkerCode();
    const swURL = typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL(new Blob([swCode], { type: 'application/javascript' }))
      : `data:application/javascript,${encodeURIComponent(swCode)}`;

    const registration = await navigator.serviceWorker.register(swURL, { scope: '/' });

    // Guard against reload loops — only reload once per update cycle
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloading) return;
      reloading = true;
      window.location.reload();
    });

    // Poll for updates every 60 s so long-running sessions pick up new builds
    setInterval(() => registration.update(), 60_000);

    console.info('[PWA] Service Worker registered successfully.');
  } catch (err) {
    console.warn('[PWA] Service Worker registration failed:', err);
  }
}

// ─────────────────────────────────────────────
// Inline Service Worker source as a string
// (avoids needing a physical /sw.js at root)
// ─────────────────────────────────────────────
function getServiceWorkerCode(): string {
  const CACHE_NAME = 'calypso-safety-v5';

  return `
const CACHE_NAME = '${CACHE_NAME}';
const APP_VERSION = '3.0';
const PRECACHE_URLS = ['/'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(PRECACHE_URLS).catch(() => {});
    }).then(() => self.skipWaiting())
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  const isAPI =
    url.pathname.startsWith('/api/') ||
    url.pathname.includes('/agents/') ||
    url.pathname.includes('/conversations/') ||
    url.pathname.includes('/chat') ||
    event.request.url.includes('taskade.com/api') ||
    event.request.url.includes('taskade.com/a/');

  if (isAPI || event.request.method !== 'GET') {
    event.respondWith(fetch(event.request));
    return;
  }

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
          const root = await caches.match('/');
          return root ?? new Response('Offline — please reload when connected.', {
            status: 503,
            headers: { 'Content-Type': 'text/plain' },
          });
        })
    );
    return;
  }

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
`;
}

// ─────────────────────────────────────────────
// ─────────────────────────────────────────────
// Purge stale caches immediately on boot
// Mobile browsers may have old named caches that predate the current version.
// Delete all caches whose name is not the current one so the fresh build loads.
// ─────────────────────────────────────────────
const CURRENT_CACHE = 'calypso-safety-v5';

function purgeOldCaches(): void {
  if (!('caches' in window)) return;
  caches.keys().then((keys) => {
    keys.forEach((key) => {
      if (key !== CURRENT_CACHE) {
        caches.delete(key).catch(() => {});
      }
    });
  }).catch(() => {});
}

// ─────────────────────────────────────────────
// Setup — call once at app boot
// ─────────────────────────────────────────────
export function setupPWA(): void {
  // Immediately evict any stale caches from previous builds
  purgeOldCaches();

  injectManifest();

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => registerServiceWorker());
  } else {
    // Defer SW registration slightly so it doesn't block first paint
    setTimeout(() => registerServiceWorker(), 1000);
  }
}
