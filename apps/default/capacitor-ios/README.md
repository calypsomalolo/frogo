# Frog OS - Capacitor iOS Wrapper

This directory contains the exportable native iOS package for Frog OS. It is a
thin Capacitor shell around the existing Frog OS web application. Taskade
remains the only place where the product is developed; this package only adds
the native iOS runtime, plugins, and App Store packaging metadata.

## What is included

- Capacitor 6 iOS project configuration (`capacitor.config.json`).
- Native plugin manifest: camera, network, push notifications, share, print,
  secure storage, splash screen, status bar.
- Shell scripts to generate the Xcode project, sync web assets, build, and
  archive for App Store Connect.
- Apple privacy manifest and entitlements templates.
- Web-app patches that add native capabilities when the bundle runs inside iOS.
- Build and TestFlight distribution documentation.

## What is NOT included (you provide these)

- The compiled Frog OS web assets (`dist/`). Export them from Taskade before
  each native build.
- A 1024x1024 logo source for icon/splash generation (`assets/logo.png`).
- Your Apple Developer team ID, bundle ID, provisioning profiles, and signing
  certificates.
- Push notification backend endpoints (token storage / sending).

## How to get this package

The source package lives at `app/capacitor-ios/` inside the Frog OS workspace.
It is included when you export the app with **Publish → Download .tsk** or
**Publish → Export to GitHub**. Because Taskade's build sandbox cannot produce
binary archives or extensionless filenames, there is no pre-built `.zip` or
`.ipa`; the package must be finalized on a Mac with Xcode.

See [EXPORT.md](EXPORT.md) for the two export paths:

1. **Export from Taskade** and rename `gitignore.md` to `.gitignore`.
2. **Run `scripts/create-export-package.sh` on a Mac** to produce a clean zip
   that already includes `.gitignore` and an `export-manifest.txt`.

## Quick start

1. **Prepare a macOS machine with:**
   - macOS 14+
   - Xcode 15+
   - Node.js 20+
   - An active Apple Developer Program membership.

2. **Export the Frog OS web build from Taskade:**
   - Open the Frog OS app in Taskade.
   - **Publish → Download .tsk** (Pro/plan permitting).
   - Extract the ZIP. The web assets are usually under `apps/<app-id>/dist/`.
   - Copy the `dist/` folder into `app/capacitor-ios/dist/`.
   - Or follow `scripts/export-from-taskade.md`.

3. **Add your logo:**
   - Place a 1024x1024 PNG at `assets/logo.png`.

4. **Run setup:**
   ```bash
   cd app/capacitor-ios
   npm install
   npm run setup
   ```

5. **Configure signing in Xcode:**
   ```bash
   npm run open:ios
   ```
   - Select the **App** target.
   - Set the bundle identifier (e.g. `com.bossfrogoperations.frogos`).
   - Choose your Apple Developer team.
   - Enable Push Notifications and required capabilities.

6. **Build and archive:**
   ```bash
   export TEAM_ID="YOUR_TEAM_ID"
   export PROVISIONING_PROFILE_SPECIFIER="Frog OS App Store"
   npm run build:ios
   ```

See [SETUP.md](SETUP.md) and [DISTRIBUTION.md](DISTRIBUTION.md) for the full
workflow.

## Architecture

```
┌─────────────────────────────────────────────┐
│            Frog OS iOS App                  │
│  ┌─────────────────────────────────────┐    │
│  │  WKWebView (Capacitor)              │    │
│  │  ┌───────────────────────────────┐  │    │
│  │  │  Bundled Frog OS web build    │  │    │
│  │  │  (exported from Taskade)      │  │    │
│  │  └───────────────────────────────┘  │    │
│  └─────────────────────────────────────┘    │
│  ┌─────────┐ ┌─────────┐ ┌──────────────┐  │
│  │ Camera  │ │ Network │ │ Push Notif.  │  │
│  │ Share   │ │ Printer │ │ Secure Store │  │
│  └─────────┘ └─────────┘ └──────────────┘  │
└─────────────────────────────────────────────┘
            │
            ▼
┌─────────────────────────────────────────────┐
│  Existing Frog OS production backend        │
│  (Taskade / Genesis / your services)        │
└─────────────────────────────────────────────┘
```

The web build bundled inside the iOS app is identical to the build Taskade
hosts. All backend APIs, agents, flows, and database synchronization continue
to use the existing production infrastructure. No production data is migrated
and no separate application codebase is maintained.

## App Store compliance

See [COMPLIANCE.md](COMPLIANCE.md) for the Apple guideline 2.5.2 and 4.2
analysis. In short:

- The executable web bundle is embedded in the binary and updated only through
  App Store releases.
- Live data, configuration, and non-executable assets are loaded from the
  production backend.
- The existing Frog OS update controller and service worker are gated so they
  cannot download executable code into the native app.

## Documentation index

| File | Purpose |
| ---- | ------- |
| [SETUP.md](SETUP.md) | macOS/Xcode setup, web asset export, simulator run. |
| [DISTRIBUTION.md](DISTRIBUTION.md) | TestFlight, App Store, signing, CI. |
| [PRIVACY.md](PRIVACY.md) | Permissions, privacy manifest, usage strings. |
| [COMPLIANCE.md](COMPLIANCE.md) | App Store guideline 2.5.2 and 4.2 notes. |
| [scripts/export-from-taskade.md](scripts/export-from-taskade.md) | How to export the web build. |
| [web-app-patches/README.md](web-app-patches/README.md) | Native feature bridge modules. |

## Support

This package is prepared for external compilation because Taskade's sandbox
environment cannot run Xcode or native iOS builds. Run all Capacitor and Xcode
commands on a Mac with Xcode installed.
