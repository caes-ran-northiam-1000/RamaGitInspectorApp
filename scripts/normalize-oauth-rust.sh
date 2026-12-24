#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

cargo fmt --all
cargo metadata --format-version 1 > /dev/null
cargo test -p rama-core --all-targets
