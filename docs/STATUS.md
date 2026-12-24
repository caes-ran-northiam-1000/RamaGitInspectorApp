# Implementation status

## Stage 1 stabilization — branch `1000`

This branch is the Stage 1 implementation line created directly from `main`. The canonical integration/release branch remains `main`. Branch protection/ruleset settings were not changed by this run; a repository administrator must still enable protection for `main` and require the named CI/security checks in GitHub Settings.

Stage 1 acceptance is based on verified results, not planned work. The required gates are:
- reproducible npm installation and a compatible ESLint toolchain;
- a consolidated Rust HTTP dependency graph with current security advisories addressed;
- strict TypeScript checks, including test sources;
- consistent branch, contribution and security documentation;
- independent frontend, portable Rust, E2E, security and native macOS CI checks.

GitHub cloud collaboration uses the OAuth Device Flow. The Rust backend stores access and refresh tokens only in macOS Keychain and performs authenticated GitHub API requests. The GitHub tab exposes repository, pull request, branch, issue and Actions data. Git transport remains local: GitHub HTTPS remotes use a per-process Keychain-backed askpass helper, while SSH and non-GitHub remotes use their configured local authentication.

### Verification status

The repository was inspected before implementation. Baseline findings on December 24 were an ESLint peer-dependency conflict and advisories for `h2` / `rustls-pemfile`. The branch now aligns ESLint and `@eslint/js`, updates jsdom, consolidates the Rust HTTP dependency declaration and regenerates both lockfiles. The current branch contains a separate OAuth Device Flow integration: the access token and refresh token are stored in macOS Keychain, and `offline_access` is requested to opt into expiring tokens and refresh-token rotation. Git network transfers remain local and use a host-checked askpass helper only for GitHub HTTPS remotes. This OAuth flow is separate from the legacy local CLI compatibility commands.

On the latest completed CI run, frontend typecheck/lint/unit and accessibility tests/build/bundle checks, Chromium journeys, and portable Rust formatting/Clippy/tests passed. Both npm and Rust dependency audits passed. The latest run still needs a complete Apple Silicon/macOS workspace build and app bundle before this implementation can be called fully release-verified. Manual validation is also required on a Mac: enable Device Flow in the OAuth App settings, connect a test GitHub account, verify Keychain persistence/reconnect/disconnect, then perform clone/fetch/pull/push against a test HTTPS remote. Do not claim live OAuth authorization has been completed based solely on mocked CI.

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
- **Hunk-level stash:** the Working diff view can stash selected unstaged hunks using a temporary index and a standard stash commit with the original index as its second parent. Existing staged changes and unselected hunks remain in place; the stored stash can be restored with `git stash apply --index`.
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

