#!/usr/bin/env bash
# Bumps the Rama Git Inspector App version everywhere, commits, and tags.
# Usage: scripts/release.sh 1.0.0
set -euo pipefail
cd "$(dirname "$0")/.."

VERSION="${1:?usage: release.sh <semver>}"
[[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "Not a semver: $VERSION" >&2; exit 1; }
[[ -z "$(git status --porcelain)" ]] || { echo "Working tree must be clean." >&2; exit 1; }

npm version "$VERSION" --no-git-tag-version >/dev/null
sed -i '' "s/^version = \".*\"/version = \"$VERSION\"/" src-tauri/Cargo.toml 2>/dev/null || \
  sed -i "s/^version = \".*\"/version = \"$VERSION\"/" src-tauri/Cargo.toml
sed -i "s/\"version\": \".*\"/\"version\": \"$VERSION\"/" src-tauri/tauri.conf.json
sed -i '' "s/^version = \".*\"/version = \"$VERSION\"/" Cargo.toml 2>/dev/null || \
  sed -i "s/^version = \".*\"/version = \"$VERSION\"/" Cargo.toml
sed -i '' "s/APP_VERSION = \".*\"/APP_VERSION = \"$VERSION\"/" src/app/version.ts 2>/dev/null || \
  sed -i "s/APP_VERSION = \".*\"/APP_VERSION = \"$VERSION\"/" src/app/version.ts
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

git add package.json package-lock.json src-tauri/Cargo.toml src-tauri/tauri.conf.json Cargo.toml Cargo.lock src/app/version.ts
git commit -m "Release v$VERSION"
git tag -a "v$VERSION" -m "v$VERSION"
echo "Tagged v$VERSION. Push with: git push origin HEAD --follow-tags"
