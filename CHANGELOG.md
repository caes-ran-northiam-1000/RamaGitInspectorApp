# Changelog

## Unreleased — Waves A–D plus collaboration and Git intelligence
- Added GitHub issue state filtering, close/reopen operations, label-aware issue creation, and explicit task-to-issue update comments with repository write-permission checks. The issue-label input is in the issue creation form.
- Added persistent task attachments in the Git common-directory store, with file-count/size limits, sanitized names, generated task-ID validation, symlinked-root rejection, canonicalized open paths, transactional removal and task-deletion cleanup.
- Made task creation atomic for description/acceptance notes and priority through a typed `WorktreeTaskCreateInput`, and added editable GitHub issue links.
- Added metadata-only ZIP archive inspection for Actions artifacts, including traversal, symlink, encryption and suspicious-compression flags. The inspector never extracts archive contents.
- Added a real per-manifest CycloneDX generator with explicit .cdx.json filenames and stale-output removal, after the earlier workspace-wide output-path check proved ambiguous.
- Added `cargo-deny` policy enforcement for Rust dependency advisories, licenses, sources, yanked crates and dependency bans.
- Corrected Rust SBOM generation to use explicit `.cdx` output basenames, emit the supported CycloneDX 1.5 schema and consume each manifest-adjacent BOM.
- Added third-party attribution for the `caniuse-lite` CC BY 4.0 browser-compatibility dataset, plus the complete CDLA-Permissive-2.0 agreement for `webpki-roots`, in `THIRD_PARTY_NOTICES.md`; the notice file is bundled into the macOS app.
- Aligned inherited Rust package license metadata with the repository's MIT license so Rust CycloneDX SBOMs contain valid SPDX metadata.
- Added full-stack CycloneDX SBOM generation for npm and the Rust/Tauri workspace, with an npm SPDX allow-list check and 90-day CI artifact retention.
- Added GraphQL-backed pull request review-thread discovery with resolved/outdated state and in-app resolve/reopen controls.
- Added multi-line inline PR review comments, preserving both start and end diff positions from the Review Studio through the Rust GitHub API request.
- Added native-save-dialog Actions artifact downloads. Artifact ZIPs stream to a temporary file, have a 250 MiB limit, and are moved into the selected destination only after a successful download.
- Expanded the worktree task workspace with board and list layouts, task search, editable acceptance notes, and subtask completion progress.
- Removed the fixed ten-page GitHub API ceiling; paginated results can now load up to 5,000 records and fail explicitly rather than silently presenting incomplete data.
- Added an in-app GitHub Pull Request Review Studio with changed-file patches, review history, inline comments, formal review submissions and reviewer requests.
- Added a GitHub Actions Control Center with workflow discovery, job/step summaries, workflow dispatch, rerun and cancellation controls.
- Added task-oriented worktree management with linked issue metadata and task lifecycle states shared through the Git common directory.
- Added a native Git bisect regression workspace with good/bad/skip decisions, current candidate and investigation reset.
- Expanded conflict resolution to restore the base/ancestor index stage as well as ours/theirs.
- Added local repository quality checks for policy files, dependency lockfiles, GitHub Actions workflow hardening and custom Git hooks.
- Changed mutation-lock identity to the Git common directory so linked worktrees share a process-local lock.
- Corrected the Rust formatting drift in branch merge handling.
- Added multi-repository tabs with tab-specific selection state and workspace view restoration.
- Added a Git-backed repository file explorer and bounded safe file previews.
- Added draggable, keyboard-accessible sidebar and inspector splitters with persisted sizes.
- Added a side-by-side diff layout alongside unified diffs.
- Virtualized commit history rows and lazy-loaded dialogs.
- Expanded the command palette into repository search for branches, tags, stashes, recent commits, and file paths.
- Added advanced commit history filters for message, author, path, date range and Git pickaxe content search.
- Added rename-following per-file history and line-porcelain blame inspection.
- Added a Compare workspace for branch, tag and commit refs, including merge-base and ahead/behind counts.
- Added ordered multi-commit cherry-pick queues from History and Compare, with a 64-commit safety limit.
- Added a dedicated Manage workspace covering local/remote branches, remotes, tags, stashes, worktrees, submodules, Git LFS and conflict resolution.
- Connected missing remote rename/prune and remote-tag deletion commands; added branch rename, worktree creation/removal and complete remote/tag actions.
- Added selective stash inspection/restoration, branch upstream/merge controls, submodule init/update and repository-local LFS track/pull/push controls.
- Added a three-stage conflict editor with guarded write-and-stage behavior; rejects unresolved markers, oversized text, binary input and symlink escapes.
- Added a bounded repository health and credential-exposure scan covering tracked, untracked and staged Git index content; reports only finding metadata, never matched secret values.
- Added a dedicated Inspect workspace (`⌘5`) for repository health/security and GitHub collaboration, including repository browsing, issue/PR listing and issue/PR creation through the Keychain-backed device-flow account.
- Expanded recovery with typed-confirmation retention pruning, saved-patch sizes and synchronized refresh; expanded the operation journal with search and failure filtering.
- Added GitHub OAuth Device Flow setup and permission documentation; Git remote transport remains local through the Git executable.
- Added Apple Silicon `macos-26` CI, workspace Rust/TypeScript tests, Playwright, app-bundle build, bundle-size budget and reproducible Git CLI performance baseline.
- Added scheduled npm/Cargo dependency advisory auditing and tag-based draft release packaging with SHA-256 checksums; Developer ID signing and notarization are optional, explicitly configured steps.

- Made the existing interactive rebase planner reachable from the History workspace and command palette, with E2E coverage for plan ordering.
- Added unit coverage for DiffViewer selected-line staging.
- Corrected a macOS worktree path assertion and frontend TypeScript integration issues found during full CI validation.
- Upgraded React Query to 5.108.7 and Tauri CLI to 2.13.1 with a committed npm lockfile.
- Upgraded the filesystem watcher to notify 9.0.0 and aligned the declared Rust MSRV to 1.91.
- Updated GitHub Actions checkout, Node setup, artifact upload and release actions to their current major versions.

## 1.0.0
- First release identity: `Rama Git Inspector App` 1.0.0, bundle identifier `com.ramagitinspectorapp.rama`.
- Local-first Git workspace with status and staging, history, branches, remotes, stashes, conflicts, rebase,
  recovery, the repository watcher, and GitHub integration kept as an optional sign-in.
- GitHub tokens now use the 1.0.0 bundle identifier keychain service.
- Added release and signing scripts for macOS app-bundle builds.
  See `docs/STATUS.md` for verified and deferred behaviour.

## 0.1.0 (second pass)
- Line-level staging and unstaging.
- Conflict assistant; interactive rebase (reorder, squash, fixup, drop) with HEAD backed up first.
- Force push with lease: typed confirmation, backup of the remote tip, refused if the remote moved.
- Partial stash (save and restore selected paths), submodule status, Git LFS awareness.
- Filesystem watcher for live refresh; first-run Git version check.
- Theme and density toggles; word-level diff highlight; commit graph lanes; shortcut sheet (⌘/).
- Accessibility: focus-visible styles, skip link, axe and contrast checks.
- Friendlier errors with suggested actions and "Copy diagnostics" (redacted).
- Playwright end-to-end specs; fuzz tests for the diff parser and redaction; CI runs e2e and clippy on the whole workspace.

## 0.1.0 (third pass)
- Paused merge, rebase, cherry-pick or revert: continue (refused while conflicts remain), skip a rebase commit, abort, and rebase step progress.
- Stash: list a stash's files and restore only the chosen ones, keeping the stash.
