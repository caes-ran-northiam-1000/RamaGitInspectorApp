# Contributing

Rama Git Inspector is a macOS-first, local-first Git client. Keep repository operations in `crates/rama-core` and keep Tauri handlers as a thin authorization, locking and event boundary.

## Architecture rules

- Keep Git command construction in the Rust engine and invoke Git using argument arrays via `GitRunner`; never construct shell command strings from user input.
- All remote Git transport (clone, fetch, pull, push, tags, submodules and LFS) runs through the local Git executable.
- For GitHub HTTPS remotes, the Rust backend may provide a host-checked, per-process askpass helper that reads the token from macOS Keychain only when Git requests a credential. Never put tokens in remote URLs, Git config, process arguments, frontend state or logs.
- SSH remotes continue to use the user's SSH agent and keys. Non-GitHub remotes continue to use the user's configured credential helper or SSH configuration.
- GitHub cloud collaboration uses OAuth Device Flow from the Rust backend. Store access and refresh tokens only in macOS Keychain; never expose them to React or browser storage. The frontend receives profiles and API data, not tokens.
- The app uses an OAuth App public Client ID for Device Flow; it does not use a GitHub App installation model, require a client secret, or replace the local Git transport with a hosted proxy.
- Tauri handlers authorize repository paths, acquire appropriate locks for mutations, emit repository-changed events and contain no Git business logic.
- Frontend data access goes through typed services under `src/services/git-api`.
- Never log credentials, tokens, authorization headers or credential-bearing remote URLs.
- Destructive operations require explicit user confirmation and recovery backups where the operation supports them.
- Keep UI sections accessible by keyboard and screen reader; include accessible names and visible focus.

## Local checks

Install Node 22, Rust 1.91 or newer and Git. Then run:

```sh
npm ci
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
npm run benchmark:git
npm audit --audit-level=low
cargo audit
```

Build the Tauri app on Apple Silicon macOS:

```sh
npm run tauri build -- --bundles app
```

For GitHub cloud collaboration, enable Device Flow on the OAuth App configured for the application and use the GitHub tab's Connect flow. A client secret is not used or needed by the public desktop Device Flow. For local Git transport, ensure Git can use the machine's configured SSH agent or credential helper; GitHub HTTPS transport can use the app's Keychain-backed askpass integration after the OAuth connection is established.

## Tests

- Rust integration tests use temporary real Git repositories and must not depend on user repositories, keychains or network services.
- Frontend tests use Vitest and Testing Library; accessibility tests use axe-core.
- Playwright tests use the scripted Tauri backend in `tests/e2e/mockBackend.ts`. Do not make E2E tests contact real Git remotes or GitHub.
- Add regression coverage for safety boundaries, error paths and empty/uninitialized repositories.
- Device Flow, macOS Keychain persistence and real HTTPS askpass must receive a manual smoke test on macOS using a dedicated test account and repository; mocked tests do not replace that verification.

## Pull requests

Target `main` unless the PR is explicitly part of a different release train. Describe user-visible changes, architectural effects and safety implications. Include test commands and actual results. Do not state checks passed unless you ran them or can link to successful CI results.
