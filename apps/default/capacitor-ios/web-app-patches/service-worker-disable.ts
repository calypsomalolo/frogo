/**
 * Frog OS - Service Worker disable helper for native iOS builds
 *
 * The web app registers a service worker for PWA behavior. In the Capacitor
 * iOS shell the service worker can interfere with the native HTTP bridge and
 * App Store guideline 2.5.2 review expectations. Use this helper in
 * `src/main.tsx` (or wherever `setupPWA()` is called) to skip service-worker
 * registration when running inside the native app.
 *
 * Example:
 *
 *   import { isNativeApp } from '@/lib/native/native-bridge';
 *   import { setupPWA } from '@/lib/pwa';
 *
 *   if (!isNativeApp()) {
 *     setupPWA();
 *   }
 */

import { isNativeApp } from './native-bridge';

export { isNativeApp };
