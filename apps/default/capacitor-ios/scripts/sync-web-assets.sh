#!/bin/bash
set -euo pipefail

# Frog OS - Sync built web assets into the Capacitor iOS project
#
# This script copies the compiled Frog OS frontend (the same build served by
# Taskade) into the Capacitor webDir so the native iOS app bundles it locally.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_DIR="$(dirname "$SCRIPT_DIR")"

cd "$PROJECT_DIR"

WEB_DIR="${WEB_DIR:-dist}"

echo "==> Syncing web assets from '$WEB_DIR'..."

if [ ! -d "$WEB_DIR" ]; then
  echo "ERROR: '$WEB_DIR' directory not found." >&2
  echo "       Export the Frog OS build from Taskade first." >&2
  echo "       See scripts/export-from-taskade.md" >&2
  exit 1
fi

# Ensure the directory contains an index.html
if [ ! -f "$WEB_DIR/index.html" ]; then
  echo "ERROR: '$WEB_DIR/index.html' not found. The web build appears incomplete." >&2
  exit 1
fi

# Sync with Capacitor. This also copies assets into the iOS native project.
npx cap sync ios

echo "==> Web assets synced."
echo "Open Xcode with: npm run open:ios"
