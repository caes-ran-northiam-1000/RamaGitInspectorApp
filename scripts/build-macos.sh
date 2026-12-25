#!/usr/bin/env bash
# Reproducible Apple Silicon release build. Signing/notarization is optional but explicit.
set -euo pipefail
cd "$(dirname "$0")/.."

./scripts/verify-local.sh

VERSION="$(node -p "JSON.parse(require('node:fs').readFileSync('package.json', 'utf8')).version")"
APP="target/release/bundle/macos/Rama Git Inspector App.app"

npm run tauri build -- --bundles app
test -d "$APP" || { echo "Tauri app bundle not found at $APP" >&2; exit 1; }
test -s "$APP/Contents/Resources/THIRD_PARTY_NOTICES.md" || {
  echo "Third-party license notices were not bundled into the application." >&2
  exit 1
}
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $VERSION" "$APP/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$APP/Contents/Info.plist"

mkdir -p dist-release
if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  ./scripts/sign-and-notarize.sh "$APP"
  SIGNING_SUFFIX="signed"
else
  codesign --force --deep --sign - "$APP"
  SIGNING_SUFFIX="unsigned"
fi

ARCHIVE="dist-release/Rama-Git-Inspector-App-${VERSION}-macos-arm64-${SIGNING_SUFFIX}.zip"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$ARCHIVE"
shasum -a 256 "$ARCHIVE" > "$ARCHIVE.sha256"
codesign --verify --deep --strict "$APP"
echo "Release artifacts:"
ls -lh "$ARCHIVE" "$ARCHIVE.sha256"
