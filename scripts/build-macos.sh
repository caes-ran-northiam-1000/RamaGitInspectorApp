#!/usr/bin/env bash
# Builds and packages the Rama Git Inspector App macOS app bundle.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${RAMA_GITHUB_CLIENT_ID:?Set RAMA_GITHUB_CLIENT_ID to build GitHub sign-in support}"

npm run typecheck
npm test
cargo test -p rama-core

npm run tauri build -- --bundles app

mkdir -p dist-release
APP="target/release/bundle/macos/Rama Git Inspector App.app"
test -d "$APP"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion 1.0.0" "$APP/Contents/Info.plist"
mkdir -p src-tauri/target/release/bundle/macos
rm -rf "src-tauri/target/release/bundle/macos/Rama Git Inspector App.app"
ditto "$APP" "src-tauri/target/release/bundle/macos/Rama Git Inspector App.app"
rm -rf dist-release/"Rama Git Inspector App.app"
ditto "$APP" dist-release/"Rama Git Inspector App.app"
ditto -c -k --sequesterRsrc --keepParent dist-release/"Rama Git Inspector App.app" \
  dist-release/"Rama-Git-Inspector-App-1.0.0-macos.zip"
shasum -a 256 dist-release/"Rama-Git-Inspector-App-1.0.0-macos.zip" \
  > dist-release/"Rama-Git-Inspector-App-1.0.0-macos.zip.sha256"

if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  ./scripts/sign-and-notarize.sh dist-release/"Rama Git Inspector App.app"
else
  codesign --force --deep --sign - "$APP"
  codesign --force --deep --sign - "src-tauri/target/release/bundle/macos/Rama Git Inspector App.app"
  codesign --force --deep --sign - dist-release/"Rama Git Inspector App.app"
fi
echo "Artifacts in dist-release/"
