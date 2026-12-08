# Frog OS iOS - Setup Guide

## Prerequisites

- macOS 14 (Sonoma) or later.
- Xcode 15 or later from the Mac App Store or Apple Developer portal.
- Node.js 20 LTS or later and npm 10+.
- An active Apple Developer Program account.
- The Frog OS web build exported from Taskade (see
  `scripts/export-from-taskade.md`).

## 0. Prepare the package

After exporting the Frog OS workspace, locate `app/capacitor-ios/`.

### Option A - Let the export script prepare everything

On a Mac, run:

```bash
cd app/capacitor-ios
bash scripts/create-export-package.sh
```

This creates a clean zip archive on your Desktop that already contains a real
`.gitignore` and an `export-manifest.txt`. Unzip it and use that folder for the
steps below.

### Option B - Rename the gitignore manually

If you copied the folder directly from Taskade:

```bash
cd app/capacitor-ios
mv gitignore.md .gitignore
```

## 1. Install Capacitor dependencies

Open a terminal and run:

```bash
npm install
```

This installs the Capacitor CLI, the iOS platform package, and the native
plugins listed in `package.json`.

## 2. Export and copy the Frog OS web build

### From Taskade (recommended)

1. Open the Frog OS app in your Taskade workspace.
2. Click **Publish → Download .tsk**.
3. Extract the downloaded ZIP.
4. Locate the compiled web assets (usually `apps/<app-id>/dist/`).
5. Copy the contents into `app/capacitor-ios/dist/`.

### Verify the bundle

`dist/` must contain `index.html` and the JS/CSS asset folders.

```bash
ls app/capacitor-ios/dist/index.html
```

## 3. Add the iOS platform

```bash
npm run setup
```

This script:

- validates Node,
- installs dependencies,
- runs `npx cap add ios`,
- copies `templates/PrivacyInfo.xcprivacy` and `templates/App.entitlements`,
- generates icons if `assets/logo.png` exists,
- syncs web assets into the Xcode project.

If you need to regenerate the iOS project later, delete the `ios/` folder and
run `npm run setup` again.

## 4. Add branding assets

Place these files in `app/capacitor-ios/assets/`:

- `logo.png` — 1024x1024 app icon source.
- `splash.png` — 2732x2732 splash screen source (optional; logo is reused if
  missing).

Then run:

```bash
npm run icons
```

This uses `@capacitor/assets` to generate all required iOS icon and splash
sizes in `ios/App/App/Assets.xcassets`.

## 5. Configure the Xcode project

Open Xcode:

```bash
npm run open:ios
```

### Target settings

1. Select the **App** target in the project navigator.
2. On the **General** tab:
   - **Display Name**: `Frog OS`
   - **Bundle Identifier**: set your final identifier, e.g.
     `com.bossfrogoperations.frogos`. This must match
     `capacitor.config.json`.
   - **Version** and **Build**: start at `1.0.0` / `1`.
   - **Deployment**: iOS 16.0+.
   - **Devices**: iPhone and iPad.

3. On the **Signing & Capabilities** tab:
   - Select your Apple Developer team.
   - Enable **Push Notifications**.
   - Add **Background Modes**: `Remote notifications` (for silent sync pushes).
   - If you use a custom URL scheme for OIDC, add **Associated Domains**.

4. On the **Info** tab:
   - Add the usage strings from `PRIVACY.md` (camera, photo library, etc.).
   - These strings are shown to the user when iOS requests permission.

### Update capacitor.config.json if needed

If you change the bundle identifier or need to add API domains to
`allowNavigation`, edit `capacitor.config.json` and run:

```bash
npx cap sync ios
```

## 6. Run on a simulator or device

From Xcode:

- Choose an iPhone or iPad simulator.
- Press **Cmd+R** or click the run button.

From the command line:

```bash
npx cap run ios
```

For a physical device you must first configure signing and register the device
in your Apple Developer account.

## 7. Verify native plugins

Use the **Safari Web Inspector** to debug the web view:

1. Connect the device or start the simulator.
2. In Safari on your Mac, choose **Develop → [device] → App**.
3. In the console run:

   ```js
   Capacitor.isNativePlatform();
   Capacitor.getPlatform();
   Capacitor.Plugins.Camera;
   ```

If `Capacitor.Plugins.Camera` exists, the native bridge is loaded.

## 8. Apply web-app patches (optional but recommended)

The `web-app-patches/` folder contains TypeScript modules that let the Frog OS
web app use native features when it runs inside the iOS shell. To enable them:

1. Copy the files into `app/src/lib/native/`.
2. Import the helpers where needed:

   ```ts
   import { isNativeApp } from '@/lib/native/native-bridge';
   import { useNativeNetwork } from '@/lib/native/use-native-network';
   import { captureNativePhoto } from '@/lib/native/native-camera';
   ```
3. Guard calls with `isNativeApp()` so the web app keeps working in Taskade.

See `web-app-patches/README.md` for a complete list.

## Next step

When the app runs correctly on a simulator, follow [DISTRIBUTION.md](DISTRIBUTION.md)
to archive and upload to TestFlight.
