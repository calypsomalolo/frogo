#!/bin/bash
set -euo pipefail

# Frog OS - Generate iOS app icons and splash screens from a single logo source.
#
# Place a 1024x1024 PNG at assets/logo.png, then run:
#   npm run icons

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

LOGO_PNG="assets/logo.png"
LOGO_JPG="assets/logo.jpg"

if [ -f "$LOGO_PNG" ]; then
  LOGO="$LOGO_PNG"
elif [ -f "$LOGO_JPG" ]; then
  LOGO="$LOGO_JPG"
else
  echo "ERROR: No logo source found at assets/logo.png or assets/logo.jpg" >&2
  exit 1
fi

echo "==> Generating icons and splash screens from $LOGO..."

# Use a splash source if provided; otherwise reuse the logo.
SPLASH="assets/splash.png"
if [ ! -f "$SPLASH" ]; then
  SPLASH="$LOGO"
fi

# Requires @capacitor/assets to be installed.
npx capacitor-assets generate \
  --icon "$LOGO" \
  --splash "$SPLASH" \
  --ios \
  --assetPath "ios/App/App/Assets.xcassets"

echo "==> Icons and splash screens generated."
