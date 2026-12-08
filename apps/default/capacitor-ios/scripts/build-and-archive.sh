#!/bin/bash
set -euo pipefail

# Frog OS - Build and archive the iOS app for TestFlight / App Store
#
# Usage:
#   export APP_ID="com.bossfrogoperations.frogos"
#   export TEAM_ID="YOUR_APPLE_TEAM_ID"
#   export PROVISIONING_PROFILE_SPECIFIER="Frog OS App Store"
#   bash scripts/build-and-archive.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

APP_ID="${APP_ID:-com.bossfrogoperations.frogos}"
SCHEME="App"
ARCHIVE_PATH="build/FrogOS.xcarchive"
EXPORT_PATH="build/FrogOS-ipa"

if ! command -v xcodebuild &> /dev/null; then
  echo "ERROR: xcodebuild not found. Run this script on macOS with Xcode installed." >&2
  exit 1
fi

if [ ! -d "ios" ]; then
  echo "ERROR: 'ios' directory not found. Run 'npm run setup' first." >&2
  exit 1
fi

if [ -z "${TEAM_ID:-}" ]; then
  echo "WARNING: TEAM_ID is not set. Archive may fail unless signing is configured in Xcode." >&2
fi

echo "==> Syncing web assets..."
npx cap sync ios

echo "==> Archiving Frog OS ($APP_ID)..."
xcodebuild archive \
  -workspace "ios/App/App.xcworkspace" \
  -scheme "$SCHEME" \
  -archivePath "$ARCHIVE_PATH" \
  -destination "generic/platform=iOS" \
  -allowProvisioningUpdates \
  ${TEAM_ID:+TEAM_ID="$TEAM_ID"} \
  ${PROVISIONING_PROFILE_SPECIFIER:+PROVISIONING_PROFILE_SPECIFIER="$PROVISIONING_PROFILE_SPECIFIER"}

echo "==> Exporting IPA..."

# Create export options plist if not present
EXPORT_OPTIONS="build/ExportOptions.plist"
mkdir -p build
cat > "$EXPORT_OPTIONS" << EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>method</key>
  <string>app-store-connect</string>
  <key>destination</key>
  <string>upload</string>
  <key>teamID</key>
  <string>${TEAM_ID:-}</string>
  <key>uploadSymbols</key>
  <true/>
  <key>stripSwiftSymbols</key>
  <true/>
  <key>provisioningProfiles</key>
  <dict>
    <key>$APP_ID</key>
    <string>${PROVISIONING_PROFILE_SPECIFIER:-}</string>
  </dict>
</dict>
</plist>
EOF

xcodebuild -exportArchive \
  -archivePath "$ARCHIVE_PATH" \
  -exportOptionsPlist "$EXPORT_OPTIONS" \
  -exportPath "$EXPORT_PATH"

echo ""
echo "==> Build complete."
echo "IPA location: $EXPORT_PATH/Frog OS.ipa"
echo ""
echo "Next steps:"
echo "  - Upload to App Store Connect:"
echo "    xcrun altool --upload-app --type ios --file \"$EXPORT_PATH/Frog OS.ipa\" --apiKey <API_KEY> --apiIssuer <ISSUER_ID>"
echo "  - Or open Xcode and use Product > Archive > Distribute App."
