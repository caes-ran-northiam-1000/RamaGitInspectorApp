# Rama Git Inspector App

A macOS desktop Git client built with Tauri 2, React and a pure Rust Git engine (`crates/rama-core`).
Git operations run through the Git CLI with argument arrays, never through a shell.

## Requirements

- Apple Silicon Mac (arm64), macOS 14 (Sonoma) or later for the complete local verification suite. The app's configured deployment target remains macOS 12.
- Git 2.31 or later.
- Node.js 22.13+ (recommended), 24.x or 26.x (the repository's `.nvmrc` selects Node 22).
- Stable Rust toolchain 1.91 or newer with `rustfmt` and `clippy`.
- Xcode Command Line Tools / macOS SDK.
- GitHub OAuth Device Flow is built into the app. GitHub CLI (`gh`) is optional and remains only for legacy terminal-oriented compatibility commands.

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

The primary GitHub workspace connects through GitHub OAuth Device Flow. The OAuth Client ID is a public application identifier; the desktop app does not embed a client secret. Enable **Device Flow** in the OAuth App settings before connecting an account. See [GitHub OAuth setup](docs/GITHUB_OAUTH_SETUP.md) for configuration and troubleshooting.

Rama requests these scopes:
- `repo` for repository access the signed-in account already has.
- `read:user` for the public account profile.
- `workflow` for workflow-related repository capabilities.
- `offline_access` to opt into expiring access tokens and refresh-token rotation; this adds no repository-data permission.

The Rust backend stores access and refresh tokens only in the macOS Keychain under service `com.rama.git-inspector`. The React webview never receives raw tokens, and tokens are not written to browser storage, Git configuration, remote URLs, command arguments or the operation journal. Disconnect removes both credentials from Keychain.

All Git repository transport remains local through the Git executable. For GitHub HTTPS remotes only, Rama supplies a per-process askpass invocation that retrieves the current token directly from Keychain after validating/refreshing the session. The helper checks Git's actual credential prompt host before returning a token. SSH remotes continue to use the user's SSH agent; non-GitHub hosts continue to use the user's configured Git credential helper or other local authentication. Fetch/pull use a remote's fetch URL, while push/tag/LFS-upload operations honor a configured push URL.

GitHub still controls account, organization, SSO, repository and branch-protection permissions. OAuth scopes do not grant rights the signed-in user does not possess. GitHub CLI is not required for the primary OAuth workspace; it remains optional for legacy compatibility commands.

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

- GitHub access tokens are stored only in macOS Keychain by the Rust backend; the frontend never receives them. Git transport uses a host-checked askpass helper only for GitHub HTTPS remotes.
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
- A GitHub Issues workspace with open/closed/all filters, issue close/reopen, label-aware creation and an access-checked write path.
- A GitHub Pull Request Review Studio with changed-file patches, single-line and multi-line inline comments, nested review-thread discussion, resolve/reopen controls, inline replies, formal review submissions and reviewer requests.
- A GitHub Actions Control Center with workflow discovery, run details, bounded redacted job-log previews, artifact inventory, native ZIP downloads and metadata-only archive inspection, dispatch, rerun and cancellation.
- Task-oriented worktree workspaces with a searchable board/list view, atomic acceptance-note/priority creation, editable GitHub issue links, explicit task-status comments back to GitHub issues, subtask progress and persistent common-directory attachments with path/size guards.
- A native Git bisect regression workspace with good/bad/skip decisions and investigation reset.
- A local repository quality audit for dependency lockfiles, security policy, Actions workflow permissions, custom Git hooks and bounded recent-history credential-pattern exposure.
- Base/ours/theirs selection in conflict resolution, and cross-process mutation locking across linked worktrees on Unix/macOS and Windows.

## Development quality checks

- `security/DEPENDENCY_POLICY.md` documents the Rust and npm license/source policy, approved SPDX expressions, reviewed exceptions and SBOM generation. `THIRD_PARTY_NOTICES.md` contains third-party attributions and license text, and is included in the macOS app bundle. New dependencies must be reviewed against this policy.

- `npm run check:bundle` enforces JavaScript, CSS and total asset budgets after `npm run build`.
- `npm run benchmark:git` measures Git status, history, diff and tracked-file indexing on a synthetic 1,200-file repository; the JSON result is written under `performance-results/`.
- GitHub Actions runs frontend checks, portable Rust engine formatting/Clippy/tests on Linux and Windows, Chromium journeys and the full Apple Silicon workspace build as separate gated jobs.
- CI and local verification install from the committed lockfiles with `npm ci`; CI does not mutate source or dependency locks. npm's full dependency audit and Cargo's advisory audit run as independent workflow jobs.
- Tag builds create a draft GitHub Release with the arm64 archive and SHA-256 checksum. Archives are marked unsigned unless Developer ID signing and notarization secrets are configured.

## Layout

- `crates/rama-core`: portable Git engine, parsing, validation and repository operations; no GUI dependencies
- `src-tauri`: Tauri commands/events, app state, Keychain-backed OAuth and platform services
- `src`: React frontend and typed Git service clients
- `docs`: historical design draft, current architecture guides, ADRs and verification status

## License

MIT. See `LICENSE`.

## Testing notes

- `npm test`: unit and component tests, including accessibility and contrast checks.
- `npm run e2e`: Playwright specs in Chromium against a scripted backend. Set `PW_CHROME_PATH` to use an installed Chrome.
- `cargo test --workspace --all-targets`: engine and Tauri-shell Rust tests.
