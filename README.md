# Rama Git Inspector App

A macOS desktop Git client built with Tauri 2, React and a pure Rust Git engine (`crates/rama-core`).
Git operations run through the Git CLI with argument arrays, never through a shell.

## Requirements
- macOS 12 or later (Windows and Linux are not targeted yet)
- Git 2.31 or later
- Node 20 or 22 (see `.nvmrc`) and a Rust toolchain

## Setup
```sh
npm install
npx tauri icon path/to/1024.png   # generates src-tauri/icons/ (not yet committed)
export RAMA_GITHUB_CLIENT_ID=<your GitHub App client id>   # public id; no secret is used
npm run tauri dev
```

## Scripts
| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server only |
| `npm run build` | Typecheck and production build |
| `npm test` | Vitest unit and component tests |
| `npm run lint` | ESLint |
| `cargo test -p rama-core` | Rust unit and integration tests (needs only Git) |
| `npm run tauri build` | macOS app bundle (needs WebKit, macOS) |

## Privacy and security
- GitHub tokens live only in the macOS Keychain. They are passed to Git through `GIT_CONFIG_*` environment
  variables and are never written to the remote URL or to the journal.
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

## GitHub integration

GitHub is optional. Configure a GitHub App Client ID and the required permissions described in [`docs/GITHUB_APP_SETUP.md`](docs/GITHUB_APP_SETUP.md) to use repository browsing, issue and pull request collaboration, or migration. OAuth user tokens remain in the operating-system keychain.

## Development quality checks

- `npm run check:bundle` enforces JavaScript, CSS and total asset budgets after `npm run build`.
- `npm run benchmark:git` measures Git status, history, diff and tracked-file indexing on a synthetic 1,200-file repository; the JSON result is written under `performance-results/`.
- GitHub Actions runs the full Apple-Silicon CI/build pipeline on `macos-26`, and a weekly npm/Cargo advisory audit.
- Tag builds create a draft GitHub Release with the arm64 archive and SHA-256 checksum. Archives are marked unsigned unless Developer ID signing and notarization secrets are configured.

## Layout
- `crates/rama-core`: Git and GitHub engine, no GUI dependencies (see `docs/adr/0004-rama-core-crate.md`)
- `src-tauri`: Tauri commands, events and app state
- `src`: React frontend
- `docs`: design plan, ADRs, status

## License
MIT. See `LICENSE`.

## Testing
- `npm test`: unit and component tests, including accessibility and contrast checks.
- `npm run e2e`: Playwright specs in Chromium against a scripted backend. Set `PW_CHROME_PATH` to use an installed Chrome.
- `cargo test -p rama-core`: engine tests against real Git repositories, plus fuzz properties.
- `cargo test -p rama-core --test keychain -- --ignored`: keychain round trip, run on a Mac only.
