# Web App Patches for Native iOS Features

These TypeScript modules are designed to be copied into the Frog OS web
application source (under `app/src/lib/native/` or `app/src/hooks/`) before the
native bundle is built. They use the global `window.Capacitor` object that the
Capacitor iOS runtime injects, so the web app does not need to add Capacitor
packages to its own `package.json`.

## How to apply

1. Copy the files from this folder into `app/src/lib/native/`.
2. Import and use them only from code paths that run inside the native app.
3. Guard every call with `isNativeApp()` so the web app keeps working in the
   browser when you continue developing in Taskade.

```ts
import { isNativeApp } from '@/lib/native/native-bridge';

if (isNativeApp()) {
  // safe to call native features
}
```

## Files

| File | Purpose |
| ---- | ------- |
| `native-bridge.ts` | Core detection, type declarations, safe plugin accessor. |
| `use-native-network.ts` | React hook for online/offline status. |
| `native-camera.ts` | Capture photos with the native camera. |
| `native-share-print.ts` | Share and print generated PDFs. |
| `native-manifest-offline.ts` | Offline queue for manifest check-ins. |
| `native-auth-storage.ts` | Keychain-backed token persistence adapter. |
| `push-notifications.ts` | Register and receive push notifications. |
| `service-worker-disable.ts` | Disable service-worker registration in native builds. |

## Keeping Taskade as the primary environment

These modules are additive. They do not replace existing web implementations;
they only provide native fallbacks when `window.Capacitor` is present. The web
app continues to work in Taskade preview and in mobile Safari exactly as before.

When you publish the web app, nothing in these modules runs unless the bundle is
loaded by the Capacitor iOS shell.
