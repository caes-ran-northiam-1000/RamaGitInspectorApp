#!/usr/bin/env bash
# Resolve lockfiles from the current manifests and verify clean npm installation.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== Resolve npm lockfile from package.json =="
npm install --package-lock-only --ignore-scripts --no-audit --no-fund

echo "== Verify npm ci against the refreshed lockfile =="
npm ci

echo "== Resolve all workspace Cargo dependencies =="
cargo metadata --format-version 1 > /dev/null

echo "== Verify lockfiles exist and are non-empty =="
test -s package-lock.json
test -s Cargo.lock

echo "Lockfiles refreshed successfully. The workflow uploads them as a reviewable artifact; it does not write to the repository."
