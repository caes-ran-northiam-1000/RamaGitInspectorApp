#!/usr/bin/env bash
# Times the Git engine's integration suites in release mode. Not a micro-benchmark harness.
set -euo pipefail
cd "$(dirname "$0")/.."
time cargo test --release -p rama-core --test status_and_diff --test partial_staging --test commits_and_history
