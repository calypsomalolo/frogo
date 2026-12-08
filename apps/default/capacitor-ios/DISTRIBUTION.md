# Frog OS iOS - TestFlight / App Store Distribution

This guide covers archiving the iOS app, uploading to App Store Connect, and
configuring TestFlight or private App Store distribution.

## 1. Archive and export IPA

Set your signing details and run:

```bash
export TEAM_ID="ABCDE12345"
export PROVISIONING_PROFILE_SPECIFIER="Frog OS App Store"
npm run build:ios
```

The script produces:

- `build/FrogOS.xcarchive`
- `build/FrogOS-ipa/Frog OS.ipa`

If the script fails, open Xcode and archive manually:

1. `npm run open:ios`
2. Choose **Any iOS Device (arm64)** as the destination.
3. **Product → Archive**.
4. When the archive completes, click **Distribute App → App Store Connect**.

## 2. Upload to App Store Connect

### Command line (recommended for CI)

Generate an App Store Connect API key in
[App Store Connect](https://appstoreconnect.apple.com):

- Users and Access → Integrations → App Store Connect API → Generate API Key.
- Download the `.p8` private key.
- Note the Issuer ID and Key ID.

Upload the IPA:

```bash
xcrun altool --upload-app \
  --type ios \
  --file "build/FrogOS-ipa/Frog OS.ipa" \
  --apiKey <KEY_ID> \
  --apiIssuer <ISSUER_ID>
```

### Xcode

1. Open the Organizer (**Window → Organizer**).
2. Select the Frog OS archive.
3. Click **Distribute App**.
4. Choose **App Store Connect**, then **Upload**.

## 3. Configure App Store Connect

### New app record

1. Go to [App Store Connect](https://appstoreconnect.apple.com).
2. **Apps → Add App**.
3. Enter:
   - **Platform**: iOS.
   - **Name**: `Frog OS`.
   - **Primary language**: English (U.S.).
   - **Bundle ID**: the same bundle ID in `capacitor.config.json`.
   - **SKU**: a unique internal identifier, e.g. `frog-os-2026-001`.
   - **User Access**: choose full or limited access.

### App Information

- **Subtitle**: optional, e.g. "Vessel operations for Calypso".
- **Category**: Travel or Utilities.
- **Content Rights**: confirm you own or have licensed all content.
- **Age Rating**: likely 4+; answer the questionnaire honestly.

### Pricing and Availability

- For **private or unlisted distribution**, see below.

## 4. Private / unlisted distribution

Apple offers two mechanisms for limited distribution:

### TestFlight (up to 10,000 testers)

- Add internal testers (Apple IDs on your team).
- Add external testers via email or public link.
- Each build must pass Apple's beta app review before external testers can use
  it, but internal testers can install immediately.

### Unlisted App Distribution (App Store)

- In App Store Connect, set **Pricing and Availability → Distribution Method**
  to **Unlisted App**.
- The app is available only via a direct link you share; it does not appear in
  App Store search or browsing.
- It still goes through full App Review.

### Custom Apps / Business (VPP)

- For crew-only distribution without public App Store presence, use
  **Apple Business Manager** and Custom Apps.
- This requires a separate Apple Business Manager relationship and is best for
  internal enterprise deployment.

## 5. Automated CI workflow

A GitHub Actions workflow template is provided in
`.github/workflows/ios-build.yml` (when present). It expects these repository
secrets:

- `APPLE_TEAM_ID`
- `APPLE_KEY_ID`
- `APPLE_ISSUER_ID`
- `APPLE_P8_BASE64` (base64-encoded `.p8` key)
- `MATCH_PASSWORD` (if using fastlane match)
- `APP_STORE_CONNECT_API_KEY`

### fastlane (optional)

For fully automated TestFlight uploads, install fastlane and create a
`Fastfile`:

```ruby
platform :ios do
  desc "Build and upload to TestFlight"
  lane :beta do
    sync_code_signing(type: "appstore")
    build_app(workspace: "ios/App/App.xcworkspace", scheme: "App")
    upload_to_testflight
  end
end
```

Use [fastlane match](https://docs.fastlane.tools/actions/match/) to share
signing certificates and provisioning profiles across your team securely.

## 6. Versioning

Update the version before each App Store submission:

1. `capacitor.config.json` does not store the version; Xcode does.
2. In Xcode, update the **App** target **Version** (e.g. `1.1.0`) and
   **Build** (e.g. `2`).
3. Also update this package's `package.json` version to match for tracking.

## 7. Rejection and resubmission checklist

If Apple rejects the build, check the most common reasons first:

- [ ] The app uses a remote `server.url` to load JavaScript (must be disabled).
- [ ] The service worker or update controller can download executable code.
- [ ] Usage strings are missing from `Info.plist`.
- [ ] Privacy manifest is incomplete.
- [ ] The app does not demonstrate meaningful native functionality beyond a
      web view.
- [ ] Sign-in flow does not complete on a real device.
- [ ] Push notification entitlement is enabled but no permission prompt is
      shown.

See [COMPLIANCE.md](COMPLIANCE.md) for detailed guidance on guideline 2.5.2
and 4.2.
