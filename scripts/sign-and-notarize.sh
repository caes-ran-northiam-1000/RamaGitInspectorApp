#!/usr/bin/env bash
# Notarizes and staples a macOS app or DMG. Requires APPLE_ID, APPLE_PASSWORD
# (app-specific) and APPLE_TEAM_ID.
set -euo pipefail

ARTIFACT="${1:?usage: sign-and-notarize.sh <Rama Git Inspector App.app|file.dmg>}"
: "${APPLE_ID:?set APPLE_ID}"
: "${APPLE_PASSWORD:?set APPLE_PASSWORD}"
: "${APPLE_TEAM_ID:?set APPLE_TEAM_ID}"

if [[ -n "${APPLE_SIGNING_IDENTITY:-}" ]]; then
  codesign --force --deep --options runtime --timestamp --sign "$APPLE_SIGNING_IDENTITY" "$ARTIFACT"
fi

xcrun notarytool submit "$ARTIFACT" \
  --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID" --wait
xcrun stapler staple "$ARTIFACT"
xcrun stapler validate "$ARTIFACT"
spctl --assess --type execute -v "$ARTIFACT" || true
