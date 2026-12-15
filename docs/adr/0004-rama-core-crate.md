# ADR 0004: Put Git and GitHub logic in a pure Rust crate

Status: Accepted

## Context
The design plan placed Git logic inside `src-tauri`. Tauri needs WebKit and GTK system libraries, so the
Git engine could not be compiled or tested on machines without them, and tests had to run through the GUI.

## Decision
All Git and GitHub logic lives in `crates/rama-core`, which has no GUI dependencies. `src-tauri` is a thin
command layer that maps `CoreError` to IPC errors and emits events.

## Consequences
- The 39 unit tests and the integration suites run against real Git repositories with `cargo test -p rama-core`.
- The Tauri shell must still be compiled and tested on macOS, where its system libraries exist.
- The layout deviates from the original plan by one crate. Everything else follows it.
