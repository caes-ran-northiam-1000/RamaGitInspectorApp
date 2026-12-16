# Implementation status

## Current verification state — 2026-12-16

Waves A–D are implemented on `caes`. The dependency audit passed on commit `2385b486`: the committed npm lockfile installs cleanly with zero reported npm vulnerabilities, and `cargo audit` passes. The first complete Apple-Silicon run passed runner validation, dependency installation and Rust formatting, but Clippy stopped on a manual path-separator comparison. That expression was corrected in commit `26ec344`. The full Rust/frontend/E2E/app-bundle pipeline must complete on the corrected commit before these waves can be called release-verified. The historical verification table below is the pre-Wave-A baseline only and does not verify the later waves.

CI and local verification use the committed lockfile as-is (`npm ci`) and check Rust formatting without modifying the source tree. The next validation pass runs the complete workspace/frontend/E2E/app-bundle gates. The local equivalent is:

```sh
git switch caes
git pull --ff-only origin caes
nvm install 22
nvm use 22
npm run doctor:macos
npm run verify:local
npm run build:macos
```


Historical pre-Wave-A baseline (not verification of Waves A–D), last run: 2026-12-15 on macOS, with Node 22 and stable Rust.

| Check | Command | Result |
| --- | --- | --- |
| Rust format | `cargo fmt --all -- --check` | clean |
| Rust lints (whole workspace, including the Tauri shell) | `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| Engine tests | `cargo test -p rama-core` | 100 tests pass (unit, advanced, operations, network, safety, commits, status, partial, fuzz) |
| Frontend types | `npm run typecheck` | clean |
| Frontend lint | `npm run lint` | clean |
| Frontend unit and component | `npm test` | 50 tests pass (includes axe-core and contrast checks) |
| Production build | `npm run build` | succeeds |
| End to end | `npm run e2e` | 11 specs pass in Chromium (backend mocked) |
| Keychain round trip | `cargo test -p rama-core --test keychain -- --ignored` | 1 test passes on macOS |
| macOS app bundle | `npm run tauri build -- --bundles app` | built successfully; ad hoc signature applied |

## Implemented
- **Git engine (`crates/rama-core`):** runner with cancellation and redacted journal; status; diff;
  hunk and line-level staging; history; branches; tags; stashes (save selected paths, restore selected paths from a stash);
  remotes; worktrees; config; commits with hook detection; fetch, pull, push (no force); clone; backups and recovery patches;
  GitHub device flow, repository creation, migration planner; conflict assistant (list, sides, take side, mark resolved);
  interactive rebase (reorder, squash, fixup, drop, with HEAD backed up first); force-push-with-lease (typed confirmation,
  remote tip backed up first, refused if the remote moved); submodule status; Git LFS awareness; filesystem watcher (`notify`:
  FSEvents on macOS, inotify on Linux); first-run Git version check; in-progress operations (continue, skip a rebase commit,
  abort, rebase step progress, refused while conflicts remain); listing a stash's files.
- **Tauri shell (`src-tauri`):** commands for all of the above; per-repo watcher emits `repo-changed`; compiles and passes clippy.
- **Frontend:** theme toggle (system, light, dark) and density toggle (comfortable, compact) in the context bar; word-level diff highlight;
  commit graph lanes in History; conflict assistant, rebase, and force-push dialogs; keyboard shortcut sheet (⌘/); focus-visible styles;
  skip link; reduced-motion rule; Git-too-old banner; friendlier error copy with suggested actions; "Copy diagnostics" (redacted,
  includes the recent journal); onboarding copy that says GitHub is optional and new repositories are created empty;
  i18n scaffold with English catalogue and fallback.
- **Tests:** property-based fuzz tests for the diff parser, path unquoting and redaction; axe-core accessibility checks on the
  welcome screen, shortcut sheet and preference controls; WCAG contrast checks computed from the real design tokens in light and dark;
  Playwright specs (including a paused rebase, a paused merge, and restoring chosen files from a stash) for open repository, stage and commit, word highlight, discard with confirmation (and cancel), migration wizard dry run
  (plan shown, no push), shortcut sheet, theme and density persistence.

## Written but not verified here
- **GitHub live behaviour**: no `RAMA_GITHUB_CLIENT_ID` was available, so live github.com sign-in was not configured or exercised.
- **Manual dev-app flows**: watcher, stash restore, conflict assistant, rebase continue/skip/abort and
  force-push-with-lease are covered by Rust and mocked E2E tests, but the full interactive macOS workflow
  was not manually exercised with a test remote.
- **Other macOS versions**: the bundle was launched only on this macOS host.
- **Apple signing**: no signing or notarization credentials were available; the release uses an ad hoc signature.
- **App icon**: the committed icon set remains placeholder artwork derived from the existing 512 x 512
  PNG; no 1024 x 1024 source PNG was supplied for `npx tauri icon`.
- **FSEvents on macOS:** the watcher is tested on Linux (inotify). The same `notify` API selects FSEvents on macOS; confirm on a Mac.
- **Playwright against the real app:** the specs run the real frontend with a scripted backend, not the Tauri binary.
- **GitHub live behaviour:** no test contacts github.com.
- **Signed release build:** `scripts/build-macos.sh` and `release.yml` have never run; they need Apple credentials.

## Not implemented
- **Tauri auto-update with signed manifests.** This needs an update endpoint and a signing key pair that only you can create and hold. Once they exist, add `tauri-plugin-updater`, set the public key and endpoint in `tauri.conf.json`, and sign each release.
- **Hunk-level stash.** The current stash workbench supports whole stashes and selective path restoration, not staging/stashing selected diff hunks.
- **Localisation beyond English.** The scaffold is in place; no other language ships.
- **GitHub review workflows beyond list/create.** The collaboration workspace lists and creates issues and pull requests; review comments, requested reviewers, merge and close controls remain outside the app.

## Suggested next steps
- Add Playwright coverage for line staging and the rebase planner.
- Add a visual regression check for the two themes and both densities.
- Run the keychain test and the signed build on a Mac before the first release.
- Set up the updater once you have a signing key and an update host.


## Wave A implementation update — 2026-12-16

The following workspace-foundation changes have been added on `caes`:

- Multi-repository tabs with per-tab file, commit, history-path, and workspace-mode restoration while the app is running.
- A repository file explorer backed by Git's tracked and unignored-untracked file listing, with filtering and bounded, path-safe text previews.
- Draggable sidebar and inspector splitters with keyboard controls, reset-on-double-click, and persisted panel widths.
- Unified and side-by-side diff layouts, retaining hunk and line selection and word-level highlighting.
- Fixed-row virtualization for commit history and lazy-loaded dialogs to reduce initial work and DOM pressure.
- A command palette that searches commands plus branches, tags, stashes, recent commits, and repository file paths.

The Git file-preview command refuses path traversal and symlink targets outside the selected repository; previews are capped at 1 MiB and identify binary content rather than attempting to render it.

**Verification note:** the baseline results above predate this Wave A change. The current Wave A changes have not been executed through the macOS build/test environment in this update session. Run the full Rust, TypeScript, lint, Vitest, Playwright, and macOS bundle checks before treating the change as release-verified. The added unit tests cover file-tree construction/filtering, tab-state restoration, and list virtualization.


## Wave B implementation update — 2026-12-16

Wave B has been implemented on `caes`:

- **Commit history explorer:** message, author, path, date range and changed-content (Git pickaxe `-S`) filters; commit signature status; multi-commit selection and ordered cherry-pick queue.
- **File history and blame:** per-file `git log --follow` history, line-porcelain attribution, commit detail and historical file diffs. Accessible from the selected file and commit changed-file list.
- **Compare workspace:** compare branch, tag, or commit references; show changed-file diffs, merge base, and left/right-only commit counts; list commits unique to the compare reference and cherry-pick a selected ordered queue.

The new Git operations resolve commit references before comparison or cherry-pick, validate repository paths, use argument arrays through `GitRunner`, and run mutations under the repository lock. Multi-commit queues are limited to 64 commits.

**Verification status:** Wave B code and integration tests have been committed, but the new work has not been run through the macOS toolchain in this session. Do not interpret the pre-Wave-A baseline test counts above as verification of Wave A or Wave B. Run formatting, whole-workspace Clippy, Rust tests, frontend typecheck/lint/unit tests, Playwright and the macOS app bundle before release.


## Wave C implementation update — 2026-12-16

Wave C has been implemented on `caes` and connected to a new **Manage** workspace (⌘4):

- **Branch center:** create, switch, rename, set upstream, merge, safely delete local branches, and check out remote-tracking branches.
- **Remote and tag center:** add/edit/rename/remove remotes, prune stale tracking refs, create lightweight or annotated tags, push tags, delete local tags with recovery backup, and delete a remote tag with typed confirmation.
- **Stash workbench:** save with optional untracked files, apply, pop, drop with a recovery backup, inspect stash contents and selectively restore paths while retaining the stash.
- **Worktree manager:** add a worktree on a new/existing branch or detached HEAD, inspect linked worktrees and remove clean worktrees.
- **Submodule manager:** inspect states and recursively initialize/update all submodules or one selected path.
- **Git LFS manager:** detect LFS, install repository-local hooks, track/untrack patterns, pull objects and push all LFS objects to a remote.
- **Conflict workbench:** inspect base/ours/theirs, edit the working result, and save+stage only after marker checks. Backend rejects binary text input, marker-bearing resolutions over the marker guard, oversized input, symbolic-link targets and paths escaping the repository root.

Additional real-Git integration tests cover conflict-editor save and stage, remote rename/prune, tag push/remote deletion and worktree creation/removal.

**Verification status:** the Wave C changes have not been run through the macOS build/test toolchain in this session. Earlier baseline test counts predate Wave A, Wave B and Wave C. Treat all three waves as pending local validation until the full Rust, frontend, E2E and macOS bundle checks pass.



## Wave D implementation update — 2026-12-16

Wave D has been implemented on `caes`:

- **Recovery and journal:** recovery now shows patch sizes and prunes expired backup refs and saved patches only after typed confirmation. The operation journal supports command/repository search and failure-only filtering while retaining full JSONL export.
- **Repository health and security:** a bounded local scan reports branch/commit/file counts, object-store size, dirty state, shallow history, stale upstreams, missing root ignore rules and unencrypted HTTP remotes. It checks tracked and non-ignored untracked filenames/content and scans the Git index separately to detect secrets staged and then removed from the working copy. It never returns matched secret text, skips symlinks and caps scan size/file count. Findings are heuristic; this is not a full malware/dependency/history scanner.
- **GitHub collaboration:** the dedicated Inspect workspace reuses the existing device flow and keychain token for repository listing, issue/PR listing, issue creation and regular/draft pull request creation. It is accessible from the mode switcher, command palette and `⌘5`. Required GitHub App permission configuration is documented in `docs/GITHUB_APP_SETUP.md`.
- **Accessibility and E2E tests:** added axe checks for the GitHub sign-in landing page and repository health view, plus Playwright coverage for health reporting and GitHub issue/PR workflows.
- **Performance engineering:** added production JavaScript/CSS/asset size budgets and a reproducible Git CLI baseline benchmark over 1,200 tracked files and 121 commits. Benchmark output is persisted as a CI artifact.
- **CI and release engineering:** added macOS Apple-Silicon CI on the current `macos-26` runner, full Rust/TypeScript/unit/E2E/build checks, npm and Cargo advisory audits, and tag-triggered draft release packaging with SHA-256 checksums. Unsigned archives are explicitly labeled; Developer ID signing/notarization runs only when credentials are supplied.

**Verification status:** the Wave D source and test changes have been committed, but local execution and the first hosted Actions runs are still required to verify compilation, lint, tests, app packaging and the GitHub API permissions. The historical verification table above remains the pre-Wave-A baseline and must not be interpreted as validation of Waves A–D.
