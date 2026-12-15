#!/usr/bin/env bash
# Installs JavaScript dependencies and checks the local toolchain.
set -euo pipefail

need() { command -v "$1" >/dev/null 2>&1 || { echo "Missing: $1 ($2)" >&2; exit 1; }; }
need git "install Git 2.31 or later"
need node "install Node 20 or 22, see .nvmrc"
need cargo "install Rust via rustup"

GIT_VERSION=$(git --version | awk '{print $3}')
echo "Git $GIT_VERSION"
npm ci
cargo fetch
echo "Bootstrap complete. Next: npm run tauri dev"
