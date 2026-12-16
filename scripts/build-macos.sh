#!/usr/bin/env bash
# Reproducible macOS release build. Signing/notarization is optional but explicit.
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="$(node -p "JSON.parse(require('node:fs').readFileSync('package.json', 'utf8')).version")"
ARCH="$(uname -m)"
[[ "$ARCH" == "arm64" ]] || { echo "This release script targets Apple Silicon (arm64); detected $ARCH." >&2; exit 1; }

cargo fmt --all -- --check
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace --all-targets

npm run typecheck
npm run lint
npm test
npx playwright install chromium
npm run e2e
npm run build
npm run check:bundle
BENCHMARK_ENFORCE=1 npm run benchmark:git

npm run tauri build -- --bundles app

APP="target/release/bundle/macos/Rama Git Inspector App.app"
test -d "$APP" || { echo "Tauri app bundle not found at $APP" >&2; exit 1; }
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
