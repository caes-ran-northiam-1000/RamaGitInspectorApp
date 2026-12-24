# Rama Git Inspector App

A macOS desktop Git client built with Tauri 2, React and a pure Rust Git engine (`crates/rama-core`).
Git operations run through the Git CLI with argument arrays, never through a shell.

## Requirements

- Apple Silicon Mac (arm64), macOS 14 (Sonoma) or later for the complete local verification suite. The app's configured deployment target remains macOS 12.
- Git 2.31 or later.
- Node.js 22.13+ (recommended), 24.x or 26.x (the repository's `.nvmrc` selects Node 22).
- Stable Rust toolchain 1.91 or newer with `rustfmt` and `clippy`.
- Xcode Command Line Tools / macOS SDK.
- GitHub CLI (`gh`) is optional and is used for GitHub account, repository, issue and pull-request features.

Windows and Linux desktop builds are not targets. The Rust engine and frontend tests can be run separately on other platforms, but the full app build is macOS-only.

## Pull, verify and build locally

The canonical integration and release branch is `main`. Work on a named topic branch and submit a pull request to `main`. For the current Stage 1 implementation branch, use `1000`.

From the repository directory:

```sh
git switch 1000
git pull --ff-only origin 1000
nvm install 22
nvm use 22
npm ci
npm run verify:local
npm run build:macos
```

`doctor:macos` checks the local Apple Silicon build prerequisites. `verify:local` performs a clean npm install and runs Rust formatting, whole-workspace Clippy and tests, TypeScript checks, ESLint, Vitest, Playwright, the production frontend build, bundle budgets and the Git CLI benchmark. `build:macos` runs those gates, builds the Tauri `.app`, verifies its signature and writes an archive plus SHA-256 checksum under `dist-release/`.

To run the app in development after installing dependencies:

```sh
npm run tauri dev
```

## Git and GitHub authentication

Rama does not register or require a Rama-owned GitHub OAuth application, client ID or client secret.

All repository transport operations use the local Git executable. Fetch, pull, push, clone, tags, LFS and migration therefore use the user's existing SSH agent, Git credential helper, or other local Git authentication configuration. On macOS, Git's configured credential helper can use Keychain.

For GitHub account, repository, issue and pull-request features, install the official GitHub CLI and authenticate it from Terminal:

```sh
brew install gh
gh auth login
gh auth setup-git
gh auth status
```

Rama invokes the local `gh` executable for GitHub API operations. It does not collect, store, display or transmit the CLI's authentication token itself. Sign-in, sign-out, account switching and credential storage remain under the user's control in GitHub CLI and the OS credential store. Organization access and write permissions are determined by the authenticated account and GitHub's own authorization checks.

If GitHub CLI is absent or unauthenticated, all local Git features remain available. Use the GitHub Management workspace to inspect detected CLI status and open the selected repository in Terminal.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run doctor:macos` | Check Apple Silicon local build prerequisites |
| `npm run verify:local` | Run the complete local formatting, lint, test and frontend quality gates |
| `npm run build:macos` | Verify, compile, bundle and archive the Apple Silicon app |
| `npm run dev` | Vite dev server only |
| `npm run build` | Typecheck and production frontend build |
| `npm test` | Vitest unit and component tests |
| `npm run e2e` | Playwright specs against the scripted backend |
| `npm run lint` | ESLint |
| `cargo test --workspace --all-targets` | Rust tests for the complete workspace |
| `npm run tauri dev` | Run the desktop application in development |
| `npm run tauri build -- --bundles app` | Build the macOS app bundle without creating the release archive |

## Privacy and security

- GitHub authentication is delegated to the user's local Git and GitHub CLI credential helpers; Rama does not keep a separate GitHub OAuth token.
- The journal is stored locally and redacts URL credentials and token-shaped strings.
- No telemetry. See `PRIVACY.md`.
- Force push is not offered in the ordinary push workflow. Destructive history rewrites require explicit confirmation and a recovery backup.
- Destructive actions create a backup ref or a recovery patch first where the operation supports it.
- Repository paths are limited to folders explicitly opened by the user in the current app session.

## Workspace capabilities

- Multi-repository tabs with independent file and commit selection.
- Git-backed repository file tree with filtered navigation and bounded previews.
- Resizable sidebar and inspector panels.
- Unified and side-by-side diffs, with hunk/line staging retained.
- Searchable commands, branches, tags, stashes, recent commits and files.
- Virtualized commit history and lazily loaded dialogs.
- Filterable commit history (message, author, path, date range and changed-content search).
- Per-file rename-following history and line-level blame attribution.
- Three-way reference comparison with merge-base and ahead/behind commit counts.
- Dedicated Git management workspace for branches, remotes, tags, stashes, worktrees, submodules, Git LFS and conflicts.
- Three-stage conflict inspection with a marker-guarded merge editor that saves and stages the resolved file.
- Repository-local Git LFS tracking, untracking and object transfer operations; recursive submodule initialization and updates.
- A bounded repository health and security scan covering Git state, HTTP remotes, sensitive filenames and high-confidence secret patterns in working files and the Git index.
- A dedicated Inspect workspace for repository health/security and GitHub collaboration.
- A recovery center with typed-confirmation retention pruning and a searchable local operation journal.
- Ordered multi-commit cherry-pick queues from history and compare-only commit ranges.
- An interactive rebase planner reachable from History and the command palette, with recovery backup before rewriting history.

## Development quality checks

- `npm run check:bundle` enforces JavaScript, CSS and total asset budgets after `npm run build`.
- `npm run benchmark:git` measures Git status, history, diff and tracked-file indexing on a synthetic 1,200-file repository; the JSON result is written under `performance-results/`.
- GitHub Actions runs frontend checks, portable Rust engine tests, Chromium journeys and the full Apple Silicon workspace build as separate jobs.
- CI and local verification install from the committed lockfiles with `npm ci`; CI does not mutate source or dependency locks. npm's full dependency audit and Cargo's advisory audit run as independent workflow jobs.
- Tag builds create a draft GitHub Release with the arm64 archive and SHA-256 checksum. Archives are marked unsigned unless Developer ID signing and notarization secrets are configured.

## Layout

- `crates/rama-core`: Git and GitHub engine, no GUI dependencies
- `src-tauri`: Tauri commands, events and app state
- `src`: React frontend
- `docs`: design plan, ADRs, status

## License

MIT. See `LICENSE`.

## Testing notes

- `npm test`: unit and component tests, including accessibility and contrast checks.
- `npm run e2e`: Playwright specs in Chromium against a scripted backend. Set `PW_CHROME_PATH` to use an installed Chrome.
- `cargo test --workspace --all-targets`: engine and Tauri-shell Rust tests.
- `RAMA_RUN_KEYCHAIN_TESTS=1 npm run verify:local`: optional legacy keychain round-trip check on macOS only.
