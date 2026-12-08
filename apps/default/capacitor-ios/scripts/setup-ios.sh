#!/bin/bash
set -euo pipefail

# Frog OS - Capacitor iOS setup script
# Run this on macOS after exporting the built web assets from Taskade.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

echo "==> Frog OS Capacitor iOS setup"
echo "Project directory: $PROJECT_DIR"

# 1. Verify Node / npm
if ! command -v node &> /dev/null; then
  echo "ERROR: Node.js is required. Install Node 20+ (https://nodejs.org)." >&2
  exit 1
fi

NODE_MAJOR=$(node -v | cut -d'.' -f1 | tr -d 'v')
if [ "$NODE_MAJOR" -lt 20 ]; then
  echo "ERROR: Node.js 20+ is required (found $(node -v))." >&2
  exit 1
fi

echo "Node version: $(node -v)"
echo "npm version: $(npm -v)"

# 2. Install dependencies
echo "==> Installing Capacitor dependencies..."
npm install

# 3. Add the iOS platform
# Capacitor defaults to a CocoaPods Xcode project. Swift Package Manager
# support is improving but not the default; remove the flag if your Capacitor
# version does not accept it.
echo "==> Adding iOS platform..."
npx cap add ios

# 4. Apply native templates (privacy manifest, entitlements, usage strings)
echo "==> Applying native templates..."

APP_DIR="ios/App/App"
if [ -d "$APP_DIR" ]; then
  # Copy privacy manifest
  if [ -f "templates/PrivacyInfo.xcprivacy" ]; then
    cp "templates/PrivacyInfo.xcprivacy" "$APP_DIR/PrivacyInfo.xcprivacy"
    echo "Copied PrivacyInfo.xcprivacy"
  fi

  # Copy entitlements
  if [ -f "templates/App.entitlements" ]; then
    cp "templates/App.entitlements" "$APP_DIR/App.entitlements"
    echo "Copied App.entitlements"
  fi
else
  echo "WARNING: iOS app directory not found at $APP_DIR. Skipping template copy." >&2
fi

# 5. Generate icons and splash screens if a logo source exists
if [ -f "assets/logo.png" ] || [ -f "assets/logo.jpg" ]; then
  echo "==> Generating app icons and splash screens..."
  bash "$SCRIPT_DIR/generate-icons.sh"
else
  echo "WARNING: No assets/logo.png or assets/logo.jpg found." >&2
  echo "         Add a 1024x1024 PNG logo and run: npm run icons" >&2
fi

# 6. Sync web assets into the iOS project
echo "==> Syncing web assets..."
bash "$SCRIPT_DIR/sync-web-assets.sh"

echo ""
echo "==> Setup complete."
echo "Next steps:"
echo "  1. Open Xcode: npm run open:ios"
echo "  2. Configure signing, bundle ID and App Store Connect team."
echo "  3. Build and run on a simulator or device."
echo ""
echo "See SETUP.md and DISTRIBUTION.md for detailed instructions."
