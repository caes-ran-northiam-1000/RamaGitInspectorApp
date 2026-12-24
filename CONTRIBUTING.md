# Contributing

Rama Git Inspector is a macOS-first, local-first Git client. Keep repository operations in `crates/rama-core` and keep Tauri handlers as a thin authorization, locking and event boundary.

## Architecture rules

- Keep Git command construction in the Rust engine and invoke Git using argument arrays via `GitRunner`; never construct shell command strings from user input.
- GitHub remote operations must use the local Git executable and its configured authentication (SSH agent or Git credential helper).
- GitHub API/collaboration features must use the locally installed GitHub CLI (`gh`); do not add a Rama-owned GitHub OAuth App, client ID or token store.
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
```

Build the Tauri app on Apple Silicon macOS:

```sh
npm run tauri build -- --bundles app
```

For GitHub collaboration, install and authenticate GitHub CLI from Terminal with `gh auth login` and `gh auth setup-git`.

## Tests

- Rust integration tests use temporary real Git repositories and must not depend on user repositories, keychains or network services.
- Frontend tests use Vitest and Testing Library; accessibility tests use axe-core.
- Playwright tests use the scripted Tauri backend in `tests/e2e/mockBackend.ts`. Do not make E2E tests contact real Git remotes or GitHub.
- Add regression coverage for safety boundaries, error paths and empty/uninitialized repositories.

## Pull requests

Target `main` unless the PR is explicitly part of a different release train. Describe user-visible changes, architectural effects and safety implications. Include test commands and actual results. Do not state checks passed unless you ran them or can link to successful CI results.
