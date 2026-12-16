# Rama Git Inspector App

A macOS desktop Git client built with Tauri 2, React and a pure Rust Git engine (`crates/rama-core`).
Git operations run through the Git CLI with argument arrays, never through a shell.

## Requirements

- Apple Silicon Mac (arm64), macOS 14 (Sonoma) or later for the complete local verification suite. The app's configured deployment target remains macOS 12.
- Git 2.31 or later.
- Node.js 22.13+ (recommended), 24.x or 26.x (the repository's `.nvmrc` selects Node 22).
- Stable Rust toolchain 1.91 or newer with `rustfmt` and `clippy`.
- Xcode Command Line Tools / macOS SDK.

Windows and Linux desktop builds are not targets. The Rust engine and frontend tests can be run separately on other platforms, but the full app build is macOS-only.

## Pull, verify and build locally

From the repository directory:

```sh
git switch caes
git pull --ff-only origin caes
nvm install 22
nvm use 22
npm run build:macos
```

`doctor:macos` checks the local Apple Silicon build prerequisites. `verify:local` performs a clean npm install and runs Rust formatting, whole-workspace Clippy and tests, TypeScript checks, ESLint, Vitest, Playwright, the production frontend build, bundle budgets and the Git CLI benchmark. `build:macos` runs those gates, builds the Tauri `.app`, verifies its signature and writes an archive plus SHA-256 checksum under `dist-release/`. Run `npm run verify:local` alone when you want the test gates without packaging the app.

To run the app in development after installing dependencies:

```sh
npm ci
npm run tauri dev
```

GitHub is optional. Set `RAMA_GITHUB_CLIENT_ID` to the public client ID of your configured GitHub App to enable device-flow sign-in. No client secret is embedded in the app.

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

- GitHub tokens live only in the macOS Keychain. They are passed to Git through `GIT_CONFIG_*` environment variables and are never written to the remote URL or to the journal.
- The journal is stored locally and redacts URL credentials and token-shaped strings.
- No telemetry. See `PRIVACY.md`.
- Force push is not offered. Pushes that would overwrite remote history are blocked.
- Destructive actions create a backup ref or a recovery patch first.

## Workspace capabilities

- Multi-repository tabs with independent file and commit selection.
- Git-backed repository file tree with filtered navigation and bounded previews.
- Resizable sidebar and inspector panels.
- Unified and side-by-side diffs, with hunk/line staging retained.
- Searchable commands, branches, tags, stashes, recent commits, and files.
- Virtualized commit history and lazily loaded dialogs.
- Filterable commit history (message, author, path, date range and changed-content search).
- Per-file rename-following history and line-level blame attribution.
- Three-way reference comparison with merge-base and ahead/behind commit counts.
- Dedicated Git management workspace for branches, remotes, tags, stashes, worktrees, submodules, Git LFS and conflicts.
- Three-stage conflict inspection with a marker-guarded merge editor that saves and stages the resolved file.
- Repository-local Git LFS tracking, untracking and object transfer operations; recursive submodule initialization and updates.
- A bounded repository health and security scan covering Git state, HTTP remotes, sensitive filenames and high-confidence secret patterns in working files and the Git index.
- A dedicated Inspect workspace (`⌘5`) for repository health/security and GitHub collaboration; it lists repositories, issues and pull requests, and creates issues and draft/regular pull requests.
- A recovery center with typed-confirmation retention pruning, plus a searchable, failure-filterable local operation journal.
- Ordered multi-commit cherry-pick queues from history and compare-only commit ranges.
- An interactive rebase planner reachable from History and the command palette, with commit reordering, pick, squash, fixup and drop actions; the backend creates a recovery backup before rewriting history.

## GitHub integration

GitHub is optional. Configure a GitHub App Client ID and the required permissions described in [`docs/GITHUB_APP_SETUP.md`](docs/GITHUB_APP_SETUP.md) to use repository browsing, issue and pull request collaboration, or migration. OAuth user tokens remain in the operating-system keychain.

## Development quality checks

- `npm run check:bundle` enforces JavaScript, CSS and total asset budgets after `npm run build`.
- `npm run benchmark:git` measures Git status, history, diff and tracked-file indexing on a synthetic 1,200-file repository; the JSON result is written under `performance-results/`.
- GitHub Actions runs the full Apple-Silicon CI/build pipeline on `macos-26`, and an independent weekly npm/Cargo advisory audit.
- CI and local verification install from the committed `package-lock.json` with `npm ci`; CI does not mutate source or dependency locks. npm's full dependency audit and Cargo's advisory audit run as independent workflow jobs.
- Tag builds create a draft GitHub Release with the arm64 archive and SHA-256 checksum. Archives are marked unsigned unless Developer ID signing and notarization secrets are configured.

## Layout

- `crates/rama-core`: Git and GitHub engine, no GUI dependencies (see `docs/adr/0004-rama-core-crate.md`)
- `src-tauri`: Tauri commands, events and app state
- `src`: React frontend
- `docs`: design plan, ADRs, status

## License

MIT. See `LICENSE`.

## Testing notes

- `npm test`: unit and component tests, including accessibility and contrast checks.
- `npm run e2e`: Playwright specs in Chromium against a scripted backend. Set `PW_CHROME_PATH` to use an installed Chrome.
- `cargo test --workspace --all-targets`: engine and Tauri-shell Rust tests.
- `RAMA_RUN_KEYCHAIN_TESTS=1 npm run verify:local`: opt into the ignored macOS Keychain round-trip test; it may prompt for Keychain access.
