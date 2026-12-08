> This file requires the `.md` extension to be kept.

# Frog OS iOS - Privacy and Permissions

## iOS usage descriptions (Info.plist)

Add these entries to `ios/App/App/Info.plist` after `npx cap add ios` generates
the project. Capacitor's plugin prompts require them; missing strings are a
common App Store rejection reason.

```xml
<key>NSCameraUsageDescription</key>
<string>Frog OS uses the camera to capture vessel, maintenance, and manifest photos.</string>

<key>NSPhotoLibraryUsageDescription</key>
<string>Frog OS needs access to your photo library so you can attach existing photos to reports and manifests.</string>

<key>NSPhotoLibraryAddUsageDescription</key>
<string>Frog OS can save captured photos to your photo library when you choose to keep a copy.</string>

<key>NSLocationWhenInUseUsageDescription</key>
<string>Frog OS uses your location to tag logbook and manifest entries with the current vessel position.</string>

<key>NSLocationAlwaysAndWhenInUseUsageDescription</key>
<string>Frog OS may record location in the background for continuous voyage logging. You can disable this in Settings.</string>

<key>NSFaceIDUsageDescription</key>
<string>Frog OS can use Face ID to unlock securely stored credentials.</string>

<key>NSUserNotificationsUsageDescription</key>
<string>Frog OS sends notifications for manifest deadlines, maintenance reminders, and operational alerts.</string>
```

> Only include permissions the app actually requests. Remove entries you do not
> use to avoid unnecessary review questions.

## Apple privacy manifest

The template at `templates/PrivacyInfo.xcprivacy` is copied into the iOS app
by `scripts/setup-ios.sh`. It declares:

- User ID (app functionality)
- Photos and videos (app functionality)
- Device ID (app functionality)
- UserDefaults access (CA92.1)
- File timestamp access (C617.1)

Review this manifest before submission. If your app collects additional data
(types of location, contacts, health, etc.), add the corresponding
`NSPrivacyCollectedDataType` entries.

## Capabilities

Enable these in Xcode under **Signing & Capabilities** if the feature is used:

| Capability | Why |
| ---------- | --- |
| Push Notifications | Native operational alerts. |
| Background Modes → Remote notifications | Silent sync pushes when app is backgrounded. |
| Background Modes → Fetch | Periodic background sync (if implemented). |
| Associated Domains | Required for universal links / OIDC redirect (`applinks:`). |
| Keychain Sharing | If sharing credentials with an Apple Watch or iPad app. |

## Data handling principles

- No production API keys or secrets are stored in the client bundle.
- Authentication tokens can be kept in the iOS Keychain via
  `@aparajita/capacitor-secure-storage`.
- Photos captured for operational records should be uploaded to the existing
  Frog OS backend; only transient thumbnails should remain on device.
- Location data should follow the same retention and consent rules as the web
  app.

## Third-party SDKs

The native wrapper depends on first-party Capacitor plugins and these community
plugins:

- `@aparajita/capacitor-secure-storage` — Keychain-backed storage.
- `@capgo/capacitor-printer` — native print dialog.

Before final submission, confirm each plugin's privacy manifest and data-use
practices match your app's disclosures. Update plugin versions if newer
manifests are released.
