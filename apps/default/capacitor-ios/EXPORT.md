# Exporting the Frog OS iOS Package

Because Taskade's build sandbox cannot produce binary archives or extensionless
files, the exportable source package is created on a Mac using the script in
this folder. This keeps Taskade as the source of truth while giving you a
standalone, Xcode-compatible bundle.

## What you will receive

After running the export script you will have a zip file containing:

- `capacitor.config.json` and Capacitor project metadata
- Native plugin configuration (`package.json`)
- Setup/build scripts (`scripts/`)
- Apple privacy manifest and entitlement templates (`templates/`)
- Web-app bridge patches (`web-app-patches/`)
- Documentation (`README.md`, `SETUP.md`, `DISTRIBUTION.md`, `COMPLIANCE.md`,
  `PRIVACY.md`, `VALIDATION.md`, `EXPORT.md`)
- A generated `.gitignore`
- An `export-manifest.txt` listing every included file

The zip intentionally excludes runtime-only directories (`node_modules/`,
`ios/`, `dist/`, generated icons) so it stays small and version-control friendly.

## Two ways to get the source

### Option A - Export from Taskade (recommended)

1. Open the Frog OS app in Taskade.
2. Choose **Publish → Download .tsk** (Pro/plan permitting).
3. Extract the ZIP. The `capacitor-ios/` folder is inside the app bundle.
4. On a Mac, rename `capacitor-ios/gitignore.md` to `.gitignore`.
5. Continue with the setup steps in [SETUP.md](SETUP.md).

### Option B - Generate a clean package on a Mac

1. Copy the `app/capacitor-ios/` folder from the exported Taskade app bundle to
   a Mac (or check it out from your exported GitHub repository).
2. Open Terminal in that folder.
3. Run:
   ```bash
   bash scripts/create-export-package.sh
   ```
   The script creates `FrogOS-Capacitor-iOS-<timestamp>.zip` on your Desktop.
4. Unzip the archive. It already contains a proper `.gitignore`.
5. Continue with [SETUP.md](SETUP.md).

## Why not a pre-built `.zip` inside Taskade?

- The sandbox does not allow extensionless filenames, so `.gitignore` cannot be
  written directly.
- The sandbox refuses binary file writes, so `.zip` and `.tar.gz` archives
  cannot be generated.
- Xcode and the iOS toolchain are not available in the sandbox, so the native
  project must be built externally regardless.

The export script resolves these limits by writing the missing files and
producing the archive on the machine that will run Xcode.

## Version-controlled frontend builds

The web assets that ship inside the iOS binary must come from a known Taskade
build. After each approved release:

1. Export the Frog OS web build from Taskade.
2. Copy `dist/` into the package.
3. Run the export script (or commit the package to your own repository).
4. Tag the commit with the app version.

This ensures the bundled frontend is version-controlled and never replaced by a
remote executable-code update inside the native app, satisfying Apple guideline
2.5.2.

## Checklist before handing the package to a builder

- [ ] `dist/` contains the exported Frog OS web build.
- [ ] `assets/logo.png` is a 1024x1024 PNG.
- [ ] `.gitignore` is present (it is created by the export script).
- [ ] `capacitor.config.json` uses the intended bundle ID.
- [ ] Apple Developer team, provisioning profile, and signing identity are known.
- [ ] Push notification backend endpoint and certificate/keys are ready.
- [ ] Offline-sync backend endpoint and idempotency strategy are ready.
- [ ] Usage descriptions in `templates/App.entitlements` and `PRIVACY.md` match
      the app's actual data collection.
