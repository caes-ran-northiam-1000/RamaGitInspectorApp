#!/usr/bin/env bash
# Verify the supported local build environment without changing machine state.
set -euo pipefail
cd "$(dirname "$0")/.."

fail() {
  printf 'ERROR: %s\n' "$1" >&2
  exit 1
}

[[ "$(uname -s)" == "Darwin" ]] || fail "The desktop app build is macOS-only."
[[ "$(uname -m)" == "arm64" ]] || fail "Apple Silicon arm64 is required; detected $(uname -m)."

MACOS_VERSION="$(sw_vers -productVersion)"
MACOS_MAJOR="${MACOS_VERSION%%.*}"
(( MACOS_MAJOR >= 14 )) || fail "The full local Playwright verification suite requires macOS 14 (Sonoma) or newer; detected $MACOS_VERSION. The built app's deployment target remains macOS 12."

for tool in git node npm rustup rustc cargo xcodebuild xcode-select xcrun codesign ditto shasum; do
  command -v "$tool" >/dev/null 2>&1 || fail "Missing required tool: $tool"
done

RUST_VERSION="$(rustc --version | awk '{print $2}')"
RUST_MAJOR="${RUST_VERSION%%.*}"
RUST_REST="${RUST_VERSION#*.}"
RUST_MINOR="${RUST_REST%%.*}"
if (( RUST_MAJOR < 1 || (RUST_MAJOR == 1 && RUST_MINOR < 91) )); then
  fail "Rust 1.91 or newer is required by the workspace dependencies; detected $RUST_VERSION."
fi

node - <<'NODE'
const [major, minor] = process.versions.node.split(".").map(Number);
const supported = (major === 22 && minor >= 13) || major === 24 || major === 26;
if (!supported) {
  console.error(`Use Node.js 22.13+ (recommended), 24.x or 26.x; found ${process.versions.node}.`);
  process.exit(1);
}
NODE

GIT_VERSION="$(git --version | awk '{print $3}')"
GIT_MAJOR="${GIT_VERSION%%.*}"
GIT_REST="${GIT_VERSION#*.}"
GIT_MINOR="${GIT_REST%%.*}"
if (( GIT_MAJOR < 2 || (GIT_MAJOR == 2 && GIT_MINOR < 31) )); then
  fail "Git 2.31 or newer is required; found $GIT_VERSION."
fi

RUST_HOST="$(rustc -vV | awk '/^host:/ {print $2}')"
[[ "$RUST_HOST" == "aarch64-apple-darwin" ]] || fail "Rust must target aarch64-apple-darwin; found $RUST_HOST."

INSTALLED_COMPONENTS="$(rustup component list --installed)"
grep -q '^rustfmt-' <<<"$INSTALLED_COMPONENTS" || fail "Install rustfmt with: rustup component add rustfmt"
grep -q '^clippy-' <<<"$INSTALLED_COMPONENTS" || fail "Install Clippy with: rustup component add clippy"

XCODE_PATH="$(xcode-select -p 2>/dev/null)" || fail "Install Xcode Command Line Tools: xcode-select --install"
[[ -d "$XCODE_PATH" ]] || fail "The selected Xcode developer directory does not exist: $XCODE_PATH"
xcrun --show-sdk-path >/dev/null 2>&1 || fail "The macOS SDK is unavailable; check the Xcode installation."

printf '\nRama Git Inspector local build environment: READY\n'
printf '  macOS: %s\n' "$(sw_vers -productVersion)"
printf '  Architecture: %s\n' "$(uname -m)"
printf '  Git: %s\n' "$GIT_VERSION"
printf '  Node: %s\n' "$(node --version)"
printf '  npm: %s\n' "$(npm --version)"
printf '  Rust: %s\n' "$(rustc --version)"
printf '  Xcode: %s\n' "$(xcodebuild -version | head -n 1)"
