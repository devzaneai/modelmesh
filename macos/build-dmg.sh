#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
BUILD_DIR="$SCRIPT_DIR/build"
APP_BUNDLE="$BUILD_DIR/ModelMesh.app"
DMG_STAGING="$BUILD_DIR/dmg-staging"
ARCH="$(uname -m)"
DMG_OUT="$BUILD_DIR/ModelMesh-macOS-${ARCH}.dmg"

if [ ! -d "$APP_BUNDLE" ]; then
  "$SCRIPT_DIR/build-app.sh"
fi

echo "==> Creating macOS .dmg installer..."
rm -rf "$DMG_STAGING" "$DMG_OUT"
mkdir -p "$DMG_STAGING"
ditto "$APP_BUNDLE" "$DMG_STAGING/ModelMesh.app"
ln -s /Applications "$DMG_STAGING/Applications"

hdiutil create \
  -volname "ModelMesh" \
  -srcfolder "$DMG_STAGING" \
  -ov \
  -format UDZO \
  "$DMG_OUT"

echo "==> Created installer image at: $DMG_OUT"
