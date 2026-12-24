#!/usr/bin/env bash
# Resolve lockfiles from the current manifests and verify clean npm installation.
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== Resolve npm lockfile from package.json =="
npm install --package-lock-only --ignore-scripts --no-audit --no-fund

echo "== Verify npm ci against the refreshed lockfile =="
npm ci

echo "== Normalize Rust formatting and verify it =="
cargo fmt --all
cargo fmt --all -- --check

echo "== Resolve all workspace Cargo dependencies =="
cargo metadata --format-version 1 > /dev/null
if cargo tree -p rama-core --edges normal | grep -q 'keyring'; then
  echo "rama-core unexpectedly depends on a credential/keychain store; GitHub auth must remain delegated to local gh and Git."
  exit 1
fi

echo "== Verify lockfiles exist and are non-empty =="
test -s package-lock.json
test -s Cargo.lock

echo "Rust formatting and lockfiles refreshed successfully. The workflow commits only generated formatting and lockfile changes."
