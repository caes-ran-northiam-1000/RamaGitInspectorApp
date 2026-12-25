# Implementation status

## Master implementation programme — 25 December 2026

The master work is being developed directly on branch `1000`. The code base now includes the first master implementation slice and a second collaboration/orchestration expansion.

- The original Apple Silicon CI failure was traced to a hard-coded developer path in `src-tauri/.cargo/config.toml`. The override is removed and a portable-configuration check runs in CI and local verification.
- At the original audit baseline, `main` and `1000` pointed to the same SHA and both reported branch protection disabled. `.github/BRANCH_PROTECTION.md` documents the ruleset and required-check policy. Activation remains an administrator-side GitHub Settings step; the connected GitHub write integration does not expose ruleset mutation.
- The master slice adds Unix/macOS `flock` and Windows `LockFileEx` cross-process advisory locks on the Git common directory, bounded recent-history credential-pattern scanning, expanded token redaction, repository permission discovery with fail-closed write controls, PR comment replies, bounded Actions log previews, artifact inventory, and backward-compatible task descriptions, priorities and subtasks.
- The continuation slice adds GraphQL review-thread discovery with resolve/reopen mutations, native-save-dialog artifact ZIP downloads (250 MiB compressed limit, temporary-file staging and atomic final move), metadata-only ZIP inspection (no extraction), board/list task views, task search, editable acceptance notes and subtask progress, persistent task attachments with generated-ID validation, attachment-root symlink rejection and canonical path checks, linked issue editing and user-triggered issue status comments, multi-line review comments that preserve start/end diff positions, and an explicit GitHub pagination cap of 5,000 records instead of silent truncation after ten pages.
- The GitHub Issues workspace now supports open/closed/all views, close/reopen, and issue creation with labels. All issue mutations use repository access checks and backend validation.
- Task creation now accepts a typed `WorktreeTaskCreateInput` and persists title, acceptance notes and priority in one backend operation; attachments are stored under the Git common directory with a 25 MiB/file, 25-files/task and 100 MiB/task limit. Open paths are canonicalized and checked to remain inside the attachment root.
- The supply-chain slice adds a committed Rust `cargo-deny` policy, an npm SPDX license allow-list with fail-closed metadata review, a CC BY 4.0 attribution notice for the Can I Use compatibility dataset, CycloneDX 1.5 SBOM generation for npm and both Rust workspace crates, and CI artifact retention. The same checks are now included in `scripts/verify-local.sh`.
- The first policy run found `webpki-roots@1.0.12` under CDLA-Permissive-2.0 and an unconstrained internal `rama-core.workspace = true` path dependency. The correction scopes the CDLA allowance to `webpki-roots`, includes the full CDLA agreement in `THIRD_PARTY_NOTICES.md`, adds the notice as a Tauri bundle resource with macOS build assertions, and pins the workspace path dependency to `=1.0.0`. The SBOM pass then surfaced an internal `UNLICENSED` Cargo metadata value that contradicted the root MIT license; the workspace metadata is now aligned to MIT so CycloneDX can emit a valid SPDX expression while `publish = false` keeps the internal crates private.
- Actions log previews are capped at 20 MiB compressed and 1 MiB extracted text, unpacked without extracting archive paths, then redacted before React receives the content. Artifact downloads write to a user-selected destination and do not extract archive contents.
- Commit `c12c274aefbfb4f027f16970363f87d502128c07` passed frontend build/typecheck/lint/unit tests, all 21 Chromium E2E journeys, Linux and Windows Rust formatting/Clippy/tests (including the separate-process lock test), and npm/Cargo dependency advisory audits. New task/issue/ZIP-inspector wiring is awaiting its own full CI run.
- Earlier continuation runs exposed and corrected a priority-field E2E selector mismatch, Rust formatting drift and an unnecessary Windows handle cast. The current head is waiting on the final Rust formatting check after the exact formatter correction.
- Live OAuth review-thread mutations and artifact downloads still need a desktop smoke test in a safe repository.
- The `cargo-deny`, npm license and npm/Cargo advisory checks passed on the last policy run. The first SBOM attempt failed on an ambiguous workspace output-path assumption. The current generator now runs the pinned CycloneDX tool separately for each manifest with explicit `--override-filename` values ending in `.cdx`, uses supported CycloneDX 1.5, removes stale files first and validates all three resulting BOMs; this exact generator correction still needs a green CI run. SBOM generation records inventory; it does not replace advisory scanning, VEX or signed provenance.
- Remaining Phase 1–4 work includes administrator activation of branch protection rulesets, full GitHub App installation-token authorization, full-history secret scanning, VEX/remediation workflows and richer GitHub suggested-change blocks. Live OAuth review-thread mutations, task-to-issue posting and artifact download/inspection still need a desktop smoke test against a safe repository.

# Implementation status

## Current branch snapshot — December 24, 2026

The active development branch is `1000`; the canonical integration/release branch is `main`. The Wave 1/2 implementation is on `1000` at `4ebe34942910173d6796abb9e83ea01c3373a16e`; it is 18 commits ahead of and zero commits behind `main`. `main` has not been changed by this development work.

The maintainer reports successful local testing of the pre-wave application, including GitHub connectivity. The new Wave 1/2 code has now passed frontend, Linux Rust, Windows Rust, Chromium E2E and dependency-audit gates. A native app smoke test against a live GitHub account is still required for the new GitHub write operations.

### Verification baseline

At the pre-wave baseline commit `0c232e1586ce9f6e04af0de3eece7fd082141b92`:
- Frontend typecheck, lint, unit/accessibility tests, production build and bundle budgets passed.
- Chromium Playwright E2E passed.
- npm and Cargo dependency audits passed.
- Linux and Windows Rust jobs stopped at `cargo fmt --check` because `crates/rama-core/src/branches.rs` needed formatting. Clippy, Rust tests and the dependent Apple Silicon build were skipped.
- The feature wave below includes the Rustfmt correction, but it must not be considered verified until the new-head CI run completes.

### Wave 1/2 verification — latest code head

At commit `4ebe34942910173d6796abb9e83ea01c3373a16e`:
- Frontend typecheck, lint, unit/accessibility tests, production build and bundle budgets passed.
- All Chromium Playwright journeys passed, including new journeys for PR reviews, Actions dispatch/rerun/cancel, worktree tasks, quality findings, bisect and base-stage conflict resolution.
- Linux and Windows portable-engine formatting, Clippy and real-Git test suites passed. Tests cover bisect lifecycle, worktree task persistence and lifecycle, shared linked-worktree locking, base/ours/theirs conflict handling, modify/delete resolution and add/add base deletion.
- npm and Cargo dependency security audits passed (audit run `51620742122`).
- CI run `51620742063` has one remaining job queued: Apple Silicon workspace verification and app bundle on `macos-26`. This is waiting for a hosted runner, not a reported build failure.
- Playwright uses a scripted Tauri backend. It verifies UI-to-command contracts, but does not perform live OAuth API writes. The maintainer should smoke-test PR review submission/reviewer requests and Actions dispatch/rerun/cancellation in a safe test repository using the built desktop app.

Branch protection remains disabled on both refs in the inspected repository settings. Signed/notarized distribution and updater configuration still require maintainer-controlled Apple credentials and update signing material.

## Wave 1 and Wave 2 implementation — December 24, 2026

### Wave 1 — Collaboration experience
- **Pull Request Review Studio:** authenticated GitHub API operations to list changed files, review submissions and inline review comments; submit comment/approve/request-changes reviews with an optional inline comment; request reviewers. The React studio presents PR metadata, patches, review history, inline discussion and review submission controls.
- **GitHub Actions Control Center:** lists workflows and recent runs, displays job/step summaries, dispatches workflows with JSON inputs, reruns complete or failed jobs, and requests cancellation. Full raw logs and artifacts remain available on GitHub; the app links to the run for those resources.
- **Worktree Task Orchestrator:** creates task records with a new branch and linked worktree, associates an optional GitHub issue URL, tracks active/review/done status, opens task worktrees and removes task worktrees. Task metadata is written under the Git common directory and is shared across linked worktrees.

### Wave 2 — Advanced Git intelligence
- **Git Bisect workspace:** starts a native `git bisect` session from explicit known-good and known-bad revisions, records good/bad/skip results, shows the current candidate and bisect log, and resets the session.
- **Three-way merge improvements:** adds selection of the common-ancestor (base) index stage alongside ours/theirs in both conflict entry points. Choosing a deleted ours/theirs side stages deletion; selecting an absent base in an add/add conflict also stages deletion. Text writes retain path and symlink guards.
- **Repository Quality Audit:** adds local checks for README/license/security policy, dependency manifests and lockfiles, root ignore rules, GitHub Actions broad permissions, privileged pull-request triggers, mutable action references and custom Git hooks. Findings include severity and remediation guidance.
- **Cross-worktree coordination:** mutation locks resolve the Git common directory, so linked worktrees share the same process-level mutation lock. A real-Git test verifies linked worktrees map to the same lock key.

These additions preserve the existing architecture: Git operations and bisect remain in the portable Rust engine; Tauri commands authorize opened repositories and coordinate mutations; OAuth credentials remain inside Rust/Keychain; Git clone/fetch/pull/push continue using the local Git executable.

### Not included in this wave
- GitHub review thread replies/resolution workflows, complete branch-protection/merge-eligibility modeling, and review suggestions across multi-line diff ranges.
- In-app raw Actions log streaming and artifact downloading; current job/step views link to GitHub for full logs and artifacts.
- Automated test-command execution during bisect; the user marks each candidate good, bad or skipped.
- Historical secret scanning, full CVE database integration, license legal analysis and generated SBOMs. The new quality audit is a local policy/hygiene scanner, not a comprehensive security product.
- Cross-process locks for multiple running Rama instances; the new common-directory lock is process-local.

**Acceptance note:** the frontend, E2E and Linux/Windows portable-engine checks are green on the latest code head. The Apple Silicon app-bundle job is still queued, and the new live GitHub write operations still need a maintainer-run smoke test in the desktop app. Do not mark the native release candidate fully accepted until those two checks are complete.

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

## Verification and maintainer-environment boundaries

- **Live application testing:** the maintainer reports successful local testing of the pre-wave desktop app, including GitHub connectivity and Git operations. This review used repository source and GitHub CI metadata; it did not launch the native macOS binary. The newly added Wave 1 and Wave 2 features require their own local desktop smoke test after the current-head CI run.
- **Manual dev-app flows:** watcher/FSEvents, stash restore, conflict assistant, rebase continue/skip/abort, force-push-with-lease and Keychain-backed HTTPS askpass should be exercised on the target Mac with a disposable test repository before release.
- **Other macOS versions:** the bundle has not been verified across the complete supported macOS version range.
- **Apple signing:** no signing or notarization credentials were available; the CI app artifact is unsigned/ad-hoc signed.
- **App icon:** the committed icon set remains placeholder artwork derived from the existing 512 x 512 PNG; no 1024 x 1024 source PNG was supplied for `npx tauri icon`.
- **Playwright against the real app:** the specs run the real frontend with a scripted backend, not the Tauri binary.
- **Signed release build:** `scripts/build-macos.sh` and the tag-based release workflow still require maintainer Apple credentials.

## Remaining product work
- **Tauri auto-update with signed manifests.** This needs an update endpoint and a signing key pair controlled by the maintainer. Once those are supplied, add tauri-plugin-updater, set the public key and endpoint in tauri.conf.json, and sign each release.
- **Partial stash follow-up:** the engine implements selected unstaged-hunk stash using a temporary index and a standard stash commit with the original index as its second parent. Real-Git regression tests cover new-file stash, index preservation, unselected hunks and selective restore. Further UI/manual product validation and additional line-level partial-stash workflows can be considered separately.
- **Localisation beyond English.** The English catalogue and fallback scaffold exist; no additional language ships. Language selection and reviewed translations are still needed.
- **Advanced GitHub review:** thread replies/resolution, multi-line inline suggestions, team reviewer workflows and in-app merge eligibility/branch-protection detail remain future work. Current Actions detail shows jobs and steps but delegates raw log and artifact access to GitHub.
- **Comprehensive security analysis:** the quality panel is a local policy/hygiene scan. It does not yet perform historical secret scanning, full CVE/database-backed dependency checks, license legal analysis or SBOM generation.
- **Cross-process mutation locking:** common-directory locking is process-local; multiple running Rama instances do not share a global lock.
- **Visual regression.** Automated accessibility/contrast checks exist, but there is no screenshot baseline suite covering both themes and both densities.

## Release tasks requiring maintainer environment or credentials
- The maintainer reports successful local GitHub and Git testing on the current machine; repeat the OAuth/Keychain/HTTPS askpass smoke test on the release candidate if the authentication build or environment changes.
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

