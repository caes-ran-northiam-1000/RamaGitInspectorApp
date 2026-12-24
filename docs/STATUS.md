# Implementation status

## Stage 1 stabilization — branch `1000`

This branch is the Stage 1 implementation line created directly from `main`. All implementation commits in this run are on branch `1000`; `main` remains unchanged. At the latest branch comparison before this status-only update, `1000` was 128 commits ahead of and zero commits behind `main`. The canonical integration/release branch remains `main`.

**Stage 1 implementation status:** all five workstreams have been addressed in code, CI and documentation. Stage 1 is not yet fully accepted because the native macOS build for the latest documentation commit is queued, GitHub branch protection remains disabled, and live OAuth/Keychain/askpass behavior still needs a manual macOS smoke test.

Stage 1 acceptance is based on verified results, not planned work. The gates are:
- reproducible npm installation and a compatible ESLint toolchain — passing in CI;
- a consolidated Rust HTTP dependency graph with current security advisories addressed — npm and Cargo audits passing in CI;
- strict TypeScript checks, including test sources — passing in CI;
- consistent branch, contribution and security documentation — implemented on `1000`;
- independent frontend, portable Rust, E2E, security and native macOS CI checks — frontend, Linux Rust, Windows Rust, Chromium E2E and both security audits pass; native macOS gate is queued.

GitHub cloud collaboration uses OAuth Device Flow. The Rust backend stores access and refresh tokens only in macOS Keychain and performs authenticated GitHub API requests. The GitHub tab exposes repository, pull request, branch, issue and Actions data. Git transport remains local: GitHub HTTPS remotes use a per-process Keychain-backed askpass helper, while SSH and non-GitHub remotes use their configured local authentication. This is an OAuth App public-client flow, not a GitHub App installation flow.

### Verification status — December 24, 2026

The initial audit found an ESLint peer-dependency conflict and Rust advisories for `h2` / `rustls-pemfile`. The branch aligns ESLint and `@eslint/js`, updates jsdom, consolidates the Rust HTTP dependency declaration and regenerates both lockfiles. Strict TypeScript checks were restored, including test sources.

On commit `22a1d9b97d1f7090c6ddb6ba0c5b9a335ad04606`, GitHub Actions run [51559142559](https://github.com/caes-ran-northiam-1000/RamaGitInspectorApp/actions/runs/51559142559) completed these prerequisite jobs successfully:
- Frontend typecheck, lint, unit/accessibility tests, production build and bundle budgets.
- Chromium Playwright journeys.
- Portable Rust formatting, Clippy with warnings denied, and real-Git tests on Linux.
- Portable Rust formatting, Clippy with warnings denied, and real-Git tests on Windows.
- Both npm and Cargo dependency audits in security run [51559142588](https://github.com/caes-ran-northiam-1000/RamaGitInspectorApp/actions/runs/51559142588).

The Apple Silicon full-workspace verification and app-bundle job is queued in that CI run; it has not been counted as a pass. The status-only documentation commit that follows triggers the same checks again. Do not claim the native macOS bundle is verified until the latest-head run reports success.

Manual validation is still required on a Mac: enable Device Flow in the OAuth App settings, connect a dedicated test GitHub account, verify Keychain persistence/reconnect/disconnect, and perform clone/fetch/pull/push against a test HTTPS remote. Mocked CI does not establish live OAuth authorization or real Keychain/askpass behavior.

## Current implementation inventory


## Implemented
- **Git engine (`crates/rama-core`):** runner with cancellation and redacted journal; status; diff;
  hunk and line-level staging; history; branches; tags; stashes (save selected paths, restore selected paths from a stash);
  remotes; worktrees; config; commits with hook detection; fetch, pull, push (no force); clone; backups and recovery patches;
  OAuth-backed GitHub repository collaboration, repository creation, migration planner; conflict assistant (list, sides, take side, mark resolved);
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
- **GitHub live behaviour**: OAuth Device Flow requires the OAuth App setting to be enabled; real authorization, Keychain persistence and Git askpass still need a manual macOS smoke test.
- **Manual dev-app flows**: watcher, stash restore, conflict assistant, rebase continue/skip/abort and
  force-push-with-lease are covered by Rust and mocked E2E tests, but the full interactive macOS workflow
  was not manually exercised with a test remote.
- **Other macOS versions**: the bundle was launched only on this macOS host.
- **Apple signing**: no signing or notarization credentials were available; the release uses an ad hoc signature.
- **App icon**: the committed icon set remains placeholder artwork derived from the existing 512 x 512
  PNG; no 1024 x 1024 source PNG was supplied for `npx tauri icon`.
- **FSEvents on macOS:** the watcher is tested on Linux (inotify). The same `notify` API selects FSEvents on macOS; confirm on a Mac.
- **Playwright against the real app:** the specs run the real frontend with a scripted backend, not the Tauri binary.
- **GitHub live behaviour:** automated E2E tests use a scripted OAuth backend; manual Device Flow, Keychain and Git askpass testing against github.com remains necessary.
- **Signed release build:** `scripts/build-macos.sh` and `release.yml` have never run; they need Apple credentials.

## Remaining product work
- **Tauri auto-update with signed manifests.** This needs an update endpoint and a signing key pair controlled by the maintainer. Once those are supplied, add tauri-plugin-updater, set the public key and endpoint in tauri.conf.json, and sign each release.
- **Partial stash follow-up:** the engine now implements selected unstaged-hunk stash using a temporary index and a standard stash commit with the original index as its second parent. Real-Git regression tests cover new-file stash, index preservation, unselected hunks and selective restore. Further UI/manual product validation and additional line-level partial-stash workflows can be considered separately; hunk-level engine support is no longer an unimplemented item.
- **Localisation beyond English.** The English catalogue and fallback scaffold exist; no additional language ships. Language selection and reviewed translations are still needed.
- **GitHub review workflows.** The collaboration workspace lists and creates issues and pull requests. Review comments, requested reviewers, approvals/request-changes, merge and close controls remain outside the app.
- **Visual regression.** Automated accessibility/contrast checks exist, but there is no screenshot baseline suite covering both themes and both densities.

## Release tasks requiring maintainer environment or credentials
- Run a manual GitHub Device Flow, Keychain and HTTPS Git askpass smoke test using a dedicated test account and repository.
- Perform and verify a Developer ID signed/notarized build after the Apple Developer credentials and certificates are configured.
- Set up the updater once a signing key and update host are available.


## Wave A implementation update — 2026-12-16

The following workspace-foundation changes were originally developed on the historical `caes` branch and are part of the current repository baseline:

- Multi-repository tabs with per-tab file, commit, history-path, and workspace-mode restoration while the app is running.
- A repository file explorer backed by Git's tracked and unignored-untracked file listing, with filtering and bounded, path-safe text previews.
- Draggable sidebar and inspector splitters with keyboard controls, reset-on-double-click, and persisted panel widths.
- Unified and side-by-side diff layouts, retaining hunk and line selection and word-level highlighting.
- Fixed-row virtualization for commit history and lazy-loaded dialogs to reduce initial work and DOM pressure.
- A command palette that searches commands plus branches, tags, stashes, recent commits, and repository file paths.

The Git file-preview command refuses path traversal and symlink targets outside the selected repository; previews are capped at 1 MiB and identify binary content rather than attempting to render it.

**Verification note:** Use the current verification state at the top of this file for the combined Wave A–D results. The historical baseline table does not verify these changes.


## Wave B implementation update — 2026-12-16

Wave B was originally implemented on the historical `caes` branch and is part of the current repository baseline:

- **Commit history explorer:** message, author, path, date range and changed-content (Git pickaxe `-S`) filters; commit signature status; multi-commit selection and ordered cherry-pick queue.
- **File history and blame:** per-file `git log --follow` history, line-porcelain attribution, commit detail and historical file diffs. Accessible from the selected file and commit changed-file list.
- **Compare workspace:** compare branch, tag, or commit references; show changed-file diffs, merge base, and left/right-only commit counts; list commits unique to the compare reference and cherry-pick a selected ordered queue.

The new Git operations resolve commit references before comparison or cherry-pick, validate repository paths, use argument arrays through `GitRunner`, and run mutations under the repository lock. Multi-commit queues are limited to 64 commits.

**Verification note:** Use the current verification state at the top of this file for the combined Wave A–D results. The historical baseline table does not verify these changes.


## Wave C implementation update — 2026-12-16

Wave C was originally implemented on the historical `caes` branch and connected to the **Manage** workspace (⌘4):

- **Branch center:** create, switch, rename, set upstream, merge, safely delete local branches, and check out remote-tracking branches.
- **Remote and tag center:** add/edit/rename/remove remotes, prune stale tracking refs, create lightweight or annotated tags, push tags, delete local tags with recovery backup, and delete a remote tag with typed confirmation.
- **Stash workbench:** save with optional untracked files, apply, pop, drop with a recovery backup, inspect stash contents and selectively restore paths while retaining the stash.
- **Worktree manager:** add a worktree on a new/existing branch or detached HEAD, inspect linked worktrees and remove clean worktrees.
- **Submodule manager:** inspect states and recursively initialize/update all submodules or one selected path.
- **Git LFS manager:** detect LFS, install repository-local hooks, track/untrack patterns, pull objects and push all LFS objects to a remote.
- **Conflict workbench:** inspect base/ours/theirs, edit the working result, and save+stage only after marker checks. Backend rejects binary text input, marker-bearing resolutions over the marker guard, oversized input, symbolic-link targets and paths escaping the repository root.

Additional real-Git integration tests cover conflict-editor save and stage, remote rename/prune, tag push/remote deletion and worktree creation/removal.

**Verification note:** Use the current verification state at the top of this file for the combined Wave A–D results. The historical baseline table does not verify these changes.



## Wave D implementation update — 2026-12-16

Wave D was originally implemented on the historical `caes` branch:

- **Recovery and journal:** recovery now shows patch sizes and prunes expired backup refs and saved patches only after typed confirmation. The operation journal supports command/repository search and failure-only filtering while retaining full JSONL export.
- **Repository health and security:** a bounded local scan reports branch/commit/file counts, object-store size, dirty state, shallow history, stale upstreams, missing root ignore rules and unencrypted HTTP remotes. It checks tracked and non-ignored untracked filenames/content and scans the Git index separately to detect secrets staged and then removed from the working copy. It never returns matched secret text, skips symlinks and caps scan size/file count. Findings are heuristic; this is not a full malware/dependency/history scanner.
- **GitHub collaboration:** the primary GitHub workspace uses OAuth Device Flow with Keychain-backed credentials for cloud repository, PR, issue, branch and Actions operations. Local Git transfers continue through the Git executable, using a host-checked Keychain askpass helper for GitHub HTTPS and the existing SSH/credential-helper paths for other remotes. Legacy CLI commands remain registered for compatibility.
- **Accessibility and E2E tests:** added axe checks for the GitHub sign-in landing page and repository health view, plus Playwright coverage for health reporting and GitHub issue/PR workflows.
- **Performance engineering:** added production JavaScript/CSS/asset size budgets and a reproducible Git CLI baseline benchmark over 1,200 tracked files and 121 commits. Benchmark output is persisted as a CI artifact.
- **CI and release engineering:** added macOS Apple-Silicon CI on the current `macos-26` runner, full Rust/TypeScript/unit/E2E/build checks, npm and Cargo advisory audits, and tag-triggered draft release packaging with SHA-256 checksums. Unsigned archives are explicitly labeled; Developer ID signing/notarization runs only when credentials are supplied.

**Verification note:** Use the current verification state at the top of this file for the combined Wave A–D results. The historical baseline table does not verify these changes.

