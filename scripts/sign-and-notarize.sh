#!/usr/bin/env bash
# Sign and notarize an app bundle, DMG or installer package.
# App bundles are zipped for Apple's notary service and stapled afterwards.
set -euo pipefail

ARTIFACT="${1:?usage: sign-and-notarize.sh <Rama Git Inspector App.app|file.dmg|file.pkg>}"
: "${APPLE_SIGNING_IDENTITY:?set APPLE_SIGNING_IDENTITY}"
: "${APPLE_ID:?set APPLE_ID}"
: "${APPLE_PASSWORD:?set APPLE_PASSWORD}"
: "${APPLE_TEAM_ID:?set APPLE_TEAM_ID}"

codesign --force --deep --options runtime --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$ARTIFACT"

SUBMISSION="$ARTIFACT"
TEMP_ARCHIVE=""
if [[ -d "$ARTIFACT" && "$ARTIFACT" == *.app ]]; then
  TEMP_BASE="$(mktemp -t rama-notary)"
  TEMP_ARCHIVE="${TEMP_BASE}.zip"
  rm -f "$TEMP_BASE"
  ditto -c -k --sequesterRsrc --keepParent "$ARTIFACT" "$TEMP_ARCHIVE"
  SUBMISSION="$TEMP_ARCHIVE"
fi
cleanup() {
  if [[ -n "$TEMP_ARCHIVE" ]]; then rm -f "$TEMP_ARCHIVE"; fi
}
trap cleanup EXIT

xcrun notarytool submit "$SUBMISSION" \
  --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait

xcrun stapler staple "$ARTIFACT"
xcrun stapler validate "$ARTIFACT"
codesign --verify --deep --strict "$ARTIFACT"
spctl --assess --type execute -v "$ARTIFACT"
