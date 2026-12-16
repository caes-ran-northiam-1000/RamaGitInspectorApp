# Contributing

Rama Git Inspector is a macOS-first, local-first Git client. Keep repository operations inside `crates/rama-core` and the existing Tauri command boundary.

## Architecture rules

- Keep Git command construction in the Rust engine and invoke Git using argument arrays via `GitRunner`; never construct shell command strings from user input.
- Tauri handlers authorize repository paths, acquire the repository lock for mutations, emit repository-changed events, and contain no Git business logic.
- Frontend data access goes through the typed services under `src/services/git-api`.
- Keep credentials out of command arguments, config files, journal entries, UI state and test fixtures.
- Destructive operations must have explicit user confirmation and use recovery backups when the underlying operation supports them.
- Keep UI sections accessible by keyboard and screen reader; include accessible names and visible focus.

## Local checks

Install Node 22, a stable Rust toolchain and Git. Then run:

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
```

Build the Tauri app on Apple Silicon macOS:

```sh
npm run tauri build -- --bundles app
```

## Tests

- Rust integration tests use temporary real Git repositories and must not depend on user repositories, keychains or network services.
- Frontend tests use Vitest and Testing Library; accessibility tests use axe-core.
- Playwright tests use the scripted Tauri backend in `tests/e2e/mockBackend.ts`. Do not make E2E tests contact real Git remotes or GitHub.
- Add regression coverage for safety boundaries, error paths and empty/uninitialized repositories.

## Pull requests

Describe user-visible changes, architectural effects and safety implications. Include test commands and actual results. Do not state checks passed unless you ran them or can link to successful CI results.
