#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BUILD_DIR="$SCRIPT_DIR/build"
APP_NAME="ModelMesh.app"
APP_BUNDLE="$BUILD_DIR/$APP_NAME"
ICONSET_DIR="$BUILD_DIR/AppIcon.iconset"
ARCH="$(uname -m)"
TARGET_ARCH="${ARCH}-apple-macosx14.0"

echo "==> Ensuring frontend production bundle is up to date..."
cd "$PROJECT_DIR"
./node_modules/.bin/vite build

echo "==> Preparing bundle directories..."
rm -rf "$BUILD_DIR"
mkdir -p "$APP_BUNDLE/Contents/MacOS" "$APP_BUNDLE/Contents/Resources" "$ICONSET_DIR"

echo "==> Generating native macOS App Icon (.icns)..."
mkdir -p /tmp/swift-module-cache
swiftc -O -module-cache-path /tmp/swift-module-cache "$SCRIPT_DIR/AppIconGenerator.swift" -o "$BUILD_DIR/icon-gen" -framework AppKit -framework CoreGraphics
"$BUILD_DIR/icon-gen" "$BUILD_DIR/icon_1024.png"

for sz in 16 32 64 128 256 512; do
  sips -z "$sz" "$sz" "$BUILD_DIR/icon_1024.png" --out "$ICONSET_DIR/icon_${sz}x${sz}.png" >/dev/null
done
cp "$BUILD_DIR/icon_1024.png" "$ICONSET_DIR/icon_1024x1024.png"

python3 - "$ICONSET_DIR" "$APP_BUNDLE/Contents/Resources/AppIcon.icns" <<'PYEOF'
import os, struct, sys

iconset_dir, out_icns = sys.argv[1], sys.argv[2]
mapping = [
    (b"icp4", "icon_16x16.png"),
    (b"icp5", "icon_32x32.png"),
    (b"ic11", "icon_32x32.png"),
    (b"ic12", "icon_64x64.png"),
    (b"ic07", "icon_128x128.png"),
    (b"ic13", "icon_256x256.png"),
    (b"ic08", "icon_256x256.png"),
    (b"ic14", "icon_512x512.png"),
    (b"ic09", "icon_512x512.png"),
    (b"ic10", "icon_1024x1024.png"),
]
chunks = []
for ostype, fname in mapping:
    with open(os.path.join(iconset_dir, fname), "rb") as f:
        data = f.read()
    chunks.append(ostype + struct.pack(">I", len(data) + 8) + data)
body = b"".join(chunks)
with open(out_icns, "wb") as f:
    f.write(b"icns" + struct.pack(">I", len(body) + 8) + body)
print(f"Packed {out_icns} ({len(body) + 8} bytes)")
PYEOF

echo "==> Compiling native ${ARCH} macOS app binary..."
swiftc -O -module-cache-path /tmp/swift-module-cache -target "$TARGET_ARCH" \
  "$SCRIPT_DIR/ModelMeshApp.swift" \
  -o "$APP_BUNDLE/Contents/MacOS/ModelMesh" \
  -framework AppKit -framework WebKit -framework Foundation

# Strip local build paths / debug symbols from binary so no filesystem paths leak in release builds
strip -x "$APP_BUNDLE/Contents/MacOS/ModelMesh" || true

cp "$SCRIPT_DIR/Info.plist" "$APP_BUNDLE/Contents/Info.plist"

# Only embed local checkout path when --local-dev is explicitly passed (never in distributable release builds)
if [ "${1:-}" = "--local-dev" ]; then
  /usr/libexec/PlistBuddy -c "Add :ModelMeshProjectDir string $PROJECT_DIR" "$APP_BUNDLE/Contents/Info.plist" 2>/dev/null || \
    /usr/libexec/PlistBuddy -c "Set :ModelMeshProjectDir $PROJECT_DIR" "$APP_BUNDLE/Contents/Info.plist"
fi

echo "==> Ad-hoc code signing app bundle..."
codesign --force --deep --sign - "$APP_BUNDLE"

echo "==> Built native macOS app at: $APP_BUNDLE"
