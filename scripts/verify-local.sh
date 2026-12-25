#!/usr/bin/env bash
# Complete local quality gate for the Apple Silicon desktop application.
set -euo pipefail
cd "$(dirname "$0")/.."

./scripts/doctor-macos.sh

echo "\n== Install exact frontend dependency tree =="
npm ci

echo "\n== Reject machine-specific build configuration =="
npm run check:portable-config

echo "\n== Complete npm dependency audit =="
npm audit --audit-level=low

echo "\n== Rust formatting =="
cargo fmt --all -- --check

echo "\n== Rust lint =="
cargo clippy --workspace --all-targets -- -D warnings

echo "\n== Rust workspace tests =="
cargo test --workspace --all-targets

echo "\n== TypeScript =="
npm run typecheck

echo "\n== ESLint =="
npm run lint

echo "\n== Frontend unit and accessibility tests =="
npm test

echo "\n== Install Playwright Chromium =="
npx playwright install chromium

echo "\n== Playwright end-to-end tests =="
npm run e2e

echo "\n== Production frontend build =="
npm run build

echo "\n== Bundle budgets =="
npm run check:bundle

echo "\n== Git CLI benchmark =="
BENCHMARK_ENFORCE=1 npm run benchmark:git

echo "\nALL LOCAL QUALITY GATES PASSED."
