> This file requires the `.md` extension to be kept.

# Frog OS iOS - App Store Compliance

This document explains how the Capacitor wrapper is designed to comply with
Apple's App Store Review Guidelines, especially **2.5.2** and **4.2**.

## Guideline 2.5.2 - Software Requirements

> Apps should be self-contained in their bundles, and may not read or write
data outside the designated container area, nor may they download, install, or
execute code, including other iOS, watchOS, macOS, or tvOS apps.

### How Frog OS complies

1. **No remote executable code loading**
   - `capacitor.config.json` does **not** set `server.url`.
   - The web application (HTML, JS, CSS) is bundled inside the iOS binary in
     `ios/App/App/public/`.
   - The bundle is produced from the same Taskade source but is frozen at the
     version submitted to App Review.

2. **No hot-code push or silent JS updates**
   - The existing `FrogoUpdateController` / `frogo-updates.ts` release-check
     logic must be gated with `isNativeApp()` so it does not attempt to
     download or apply JavaScript updates inside the native app.
   - The service worker is not registered in the native build (see
     `web-app-patches/service-worker-disable.ts`).

3. **Live data and configuration are allowed**
   - The app calls the existing Frog OS backend for records, manifests, crew,
     configuration, and non-executable assets.
   - This is standard client-server behavior and is not executable-code
     distribution.

### What you must verify before submission

- [ ] `capacitor.config.json` has no `server.url` property.
- [ ] `frogo-updates.ts` / `FrogoUpdateController.tsx` are disabled in native.
- [ ] Service worker registration is skipped when `isNativeApp()` is true.
- [ ] The archived IPA contains the full web bundle (inspect
      `Payload/Frog OS.app/App/public/`).

## Guideline 4.2 - Minimum Functionality

> Apps that are not very useful, are simply web sites bundled as apps, or do
not provide any lasting entertainment value may be rejected.

### How Frog OS demonstrates value beyond a thin wrapper

Frog OS is a production vessel-operations platform. The native app exposes
meaningful native functionality:

1. **Native camera and photo capture** (`@capacitor/camera`) for maintenance
   and manifest photos.
2. **Native share and print** (`@capacitor/share`, `@capgo/capacitor-printer`)
   for PDF logbooks and reports.
3. **Push notifications** (`@capacitor/push-notifications`) for operational
   alerts.
4. **Secure device storage** (`@aparajita/capacitor-secure-storage`) for
   credentials.
5. **Offline manifest check-in queue** with native network detection and
   background sync.
6. **iPhone and iPad optimized layouts** using the existing responsive Frog OS
   UI.

### What you must verify before submission

- [ ] Every advertised native feature is wired and testable on a real device.
- [ ] The app supports iPad multitasking and rotation.
- [ ] Camera/photo/share/print flows are reachable without leaving the app.
- [ ] Push notification permission is requested only at a meaningful moment,
      not at first launch.

## Other review considerations

### Sign-in and authentication

The web app uses OIDC with the Taskade Genesis auth provider. In the native
shell the authority URL is still:

```
https://calypso-safety-portal-4145.taskade.app/_genesis/auth
```

You must configure the Apple bundle identifier and a custom URL scheme or
universal link so the OIDC redirect returns to the app:

- Custom URL scheme: `frogos://auth/callback`
- Associated domain: `applinks:calypso-safety-portal-4145.taskade.app`

The secure storage adapter in `web-app-patches/native-auth-storage.ts` is
async, while `oidc-client-ts` `WebStorageStateStore` expects synchronous
storage. You must either use an async `StateStore` if your library version
supports it, or load/save tokens around the `UserManager` lifecycle events.

> The redirect flow must be tested on a real device. Simulators cannot receive
> universal links from a production domain.

### Privacy manifest

See [PRIVACY.md](PRIVACY.md). The privacy manifest must match the data types
collected by the app. If you add more sensors or analytics later, update the
manifest before resubmission.

### Private / unlisted distribution

This package is prepared for private or unlisted App Store distribution:

- TestFlight internal/external testing.
- Unlisted App Store link.
- Apple Business Manager Custom Apps (enterprise alternative).

Each path still requires App Review, but the app does not appear in public App
Store search when unlisted.

## Disclaimer

No packaging or documentation can guarantee Apple approval. App Review is a
human process. This package is designed to align with the guidelines, but the
final decision rests with Apple. Prepare concise review notes explaining the
native functionality and the bundled-web-asset architecture.
