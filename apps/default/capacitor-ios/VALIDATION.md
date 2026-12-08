> This file requires the `.md` extension to be kept.

# Frog OS iOS - Pre-Submission Validation Checklist

Run through this list before uploading a build to App Store Connect.

## Bundle and asset validation

- [ ] `app/capacitor-ios/dist/index.html` exists and loads in Safari without
      errors.
- [ ] `capacitor.config.json` has no `server.url` property.
- [ ] `capacitor.config.json` bundle identifier matches the Xcode target bundle
      identifier.
- [ ] `ios/App/App/public/` contains the same files as `dist/` after
      `npx cap sync ios`.

## Native feature validation (on a real device)

- [ ] App launches and shows splash screen.
- [ ] Sign-in completes and session persists across app restarts.
- [ ] Camera captures a photo and attaches it to a work order or manifest.
- [ ] Photo from library can be selected.
- [ ] A PDF logbook can be shared via the native share sheet.
- [ ] A PDF can be sent to a printer (or print preview appears).
- [ ] Network status indicator updates when airplane mode is toggled.
- [ ] Manifest check-in queued offline syncs when connectivity returns.
- [ ] Push notification permission prompt appears at the expected moment.
- [ ] A test push notification is received.

## App Store guideline validation

- [ ] `FrogoUpdateController` / `frogo-updates.ts` do not update executable code
      in native builds.
- [ ] Service worker is not registered when `isNativeApp()` is true.
- [ ] Privacy manifest is included in the archive.
- [ ] All requested permissions have usage strings in `Info.plist`.
- [ ] No production API secrets are in the bundled JS or config files.

## Signing and distribution validation

- [ ] Xcode target has a valid team and provisioning profile.
- [ ] Archive succeeds: **Product → Archive**.
- [ ] Export produces a valid `.ipa`.
- [ ] `.ipa` uploads to App Store Connect without errors.
- [ ] TestFlight build is available and installable.

## Known issues to watch for

1. **OIDC redirect loops / Keychain persistence** — test sign-in on a real
   device with the configured custom URL scheme or universal link. The secure
   storage adapter is async and must be wired into the OIDC flow correctly.
2. **Camera permission denial** — ensure the app handles denied permissions
   gracefully.
3. **Push token delivery** — verify your backend receives and stores the APNS
   token. No backend endpoint is configured yet.
4. **Offline queue conflicts** — confirm idempotency: re-syncing the same queue
   item does not create duplicate records. The queue module is a scaffold that
   must be connected to the real backend write path.
5. **Sandbox limitations** — this package was prepared inside Taskade's web-app
   sandbox. `npm install`, Xcode, and native builds cannot run here. Validate
   every script on a Mac with Xcode before submission.
