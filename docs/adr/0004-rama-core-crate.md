# ADR 0004: Keep the portable Git engine in rama-core

**Status:** Accepted

## Context

The original design placed Git operations inside `src-tauri`. That made core Git behavior depend on the desktop shell's native build environment and made it harder to test repository operations independently.

The application also needs platform-specific integration for macOS Keychain and the GitHub OAuth Device Flow. Those services should not pull desktop or Keychain dependencies into the portable Git engine.

## Decision

- Keep portable Git domain operations, parsing, validation, typed errors, recovery helpers, process execution and repository watching in `crates/rama-core`.
- Keep `src-tauri` as the desktop integration layer: Tauri command/event adapters, session repository authorization, mutation coordination, macOS Keychain access and the GitHub OAuth HTTP/device-flow service.
- Perform local and remote Git transport through the installed Git executable, using the engine's `GitRunner` argument-array process boundary.
- Keep GitHub cloud REST operations separate from Git transport. The OAuth service authenticates GitHub API calls; a host-checked Keychain-backed askpass helper may provide credentials to local Git for GitHub HTTPS remotes. SSH and non-GitHub remotes retain the user's local SSH/credential-helper setup.
- Keep raw OAuth access/refresh tokens inside the Rust platform layer and macOS Keychain. They are not frontend data.

## Consequences

- `rama-core` can be linted and tested against real temporary Git repositories without building the Tauri shell.
- Linux and Windows CI can verify the portable engine; the native Tauri application remains verified on Apple Silicon macOS.
- Keychain, OAuth Device Flow and actual GitHub HTTPS askpass require manual macOS smoke testing; mocked frontend tests do not establish live authorization.
- Tauri command handlers should not grow duplicate Git business logic. New repository operations belong in `rama-core`; platform-specific credential and desktop integration belong in `src-tauri`.
