#!/bin/bash
set -euo pipefail

# create-export-package.sh
# Run this on macOS to produce a clean, exportable Frog OS iOS source package.
# Taskade's sandbox cannot write extensionless filenames (e.g. .gitignore) or
# binary archives, so the .gitignore is written and the zip is produced here.

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PACKAGE_ROOT="$(dirname "$SCRIPT_DIR")"

cd "$PACKAGE_ROOT"

OUTPUT_DIR="${1:-$HOME/Desktop}"
TIMESTAMP=$(date +%Y%m%d-%H%M%S)
EXPORT_NAME="FrogOS-Capacitor-iOS-${TIMESTAMP}"
EXPORT_PATH="$OUTPUT_DIR/$EXPORT_NAME"

echo "Creating export package: $EXPORT_PATH"

# Copy the package contents to a staging directory, excluding runtime-only files.
mkdir -p "$EXPORT_PATH"
rsync -av --exclude='ios' \
          --exclude='node_modules' \
          --exclude='dist' \
          --exclude='assets/generated' \
          --exclude='*.zip' \
          --exclude='*.tar.gz' \
          --exclude='.DS_Store' \
          "$PACKAGE_ROOT/" "$EXPORT_PATH/"

# Write the real .gitignore (cannot be created directly inside Taskade's sandbox).
cat > "$EXPORT_PATH/.gitignore" <<'GITIGNORE'
# macOS
.DS_Store
.AppleDouble
.LSOverride

# Xcode / iOS native project artifacts
ios/DerivedData/
ios/build/
ios/*.xcworkspace/xcuserdata/
ios/*.xcodeproj/xcuserdata/
ios/*.xcodeproj/project.xcworkspace/
ios/*.ipa
ios/*.dSYM.zip
ios/*.dSYM

# Capacitor generated native project (recreated by `npx cap add ios`)
# If you choose to commit the generated ios/ directory, remove this line.
ios/

# Web build output produced by the Taskade/Frog OS frontend build step
# This folder is recreated by the asset-sync script.
dist/

# Node
node_modules/
npm-debug.log*
yarn-debug.log*
yarn-error.log*
.npm

# IDE
.idea/
.vscode/
*.swp
*.swo
*~

# Temporary / local test artifacts
*.tmp
*.log
coverage/

# Exported distribution archives (produced by this script)
*.zip
*.tar.gz

# Generated icon/splash intermediates
assets/generated/
GITIGNORE

# Create a manifest of the exported files.
find "$EXPORT_PATH" -type f | sort > "$EXPORT_PATH/export-manifest.txt"

# Package into a zip.
ZIP_FILE="$OUTPUT_DIR/${EXPORT_NAME}.zip"
( cd "$OUTPUT_DIR" && zip -r "$(basename "$ZIP_FILE")" "$EXPORT_NAME" -x "*.DS_Store" )

echo ""
echo "Export complete:"
echo "  Source folder: $EXPORT_PATH"
echo "  Zip archive:   $ZIP_FILE"
echo ""
echo "Next steps on a Mac with Xcode:"
echo "  1. Place the Frog OS web assets in ${EXPORT_PATH}/dist/"
echo "  2. Place a 1024x1024 logo at ${EXPORT_PATH}/assets/logo.png"
echo "  3. cd ${EXPORT_PATH}"
echo "  4. npm install"
echo "  5. npm run setup"
echo "  6. npm run open:ios   # configure signing"
echo "  7. npm run build:ios  # archive for TestFlight / App Store"
echo ""
echo "See EXPORT.md and SETUP.md for full instructions."
