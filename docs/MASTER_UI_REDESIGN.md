# Rama Git Inspector — master UI architecture

This document describes the redesigned React workspace shell on branch `1000`. It is a frontend reorganization of the existing Tauri 2 / React / TypeScript application. The portable Rust Git engine, Tauri command boundary, Git authorization checks, repository locks, recovery protections, OAuth storage and local Git transport are intentionally retained.

## Product structure

The application uses one primary navigation model and one canonical home for each major capability.

| Navigation group | Destination | Canonical responsibility |
| --- | --- | --- |
| Workspace | Overview | At-a-glance repository state and next actions |
| Workspace | Changes | Changed files, diff review, staging and commit creation |
| Workspace | History | Commit graph, filters, commit details, file history and blame |
| Workspace | Compare | Ref-to-ref comparison and ordered cherry-pick |
| Repository | Git Management | Branches, remotes, tags, stashes, worktrees, tasks, submodules, LFS and conflicts |
| Repository | Insights | Repository health and engineering quality checks |
| Collaboration | GitHub | Cloud repository browsing, pull requests, issues, reviews and Actions |
| Safety & activity | Recovery | Protected references, saved patches and retention cleanup |
| Safety & activity | Activity Journal | Local Git command history and live operation output |

The former Review destination is an alias for Changes. It does not expose a second, competing staging/diff surface. GitHub is a single top-level destination, not an additional tab inside Insights.

## Application shell

### Repository context

The top context bar remains the global repository control surface. It presents the selected repository, current branch, upstream divergence and dirty / in-progress state. Fetch, Pull and Push open a focused operation panel. The command palette, settings and contextual inspector remain available without duplicating the complete Git resource inventory in the main navigation.

### Repository tabs

Open repositories are displayed as a horizontal, scrollable tab strip. Selecting a tab restores that repository's active workspace and its selected file/commit/history-path state. Closing a tab returns to another open repository. The repository dropdown remains as an alternate switcher.

### Primary navigation

The left navigation is fixed and grouped by user intent. The repository file explorer appears in the Changes context; branch, tag, stash and remote inventories remain in Git Management rather than being repeated in a second permanent resource list. On narrow windows the navigation becomes an overlay; on desktop it occupies a stable column.

### Main canvas and inspector

The central canvas hosts the selected workspace. The right inspector is optional and remains contextual: it displays repository paths/configuration, GitHub account status, LFS/submodule status and advanced tools. Its width remains resizable and is preserved by the existing layout preference store.

### Operation feedback

A single bottom status strip displays the current branch, dirty count, ahead/behind state and the most recent live Git output. It subscribes to the operation store populated by Tauri progress events. Cancel calls the Rust-backed cancellation command; it does not merely hide the indicator. Paused merge/rebase/cherry-pick/revert state is shown once at the top of the workspace through the operation banner.

## Workspace specifications

### Overview

The repository command center draws from the current status snapshot, branch inventory, remotes, stashes, recent commits, local health/quality scans and registered worktree tasks. It shows:

- Current branch, upstream and ahead/behind counts.
- Working-tree change count, staged/unstaged split, unresolved conflict count and stash count.
- Recent commit subjects, authors, timestamps and short SHAs.
- Quality score and health-finding severity summary.
- Configured remotes and active worktree tasks.
- Direct navigation to Changes, History, Git Management and Insights.

The health panel explicitly describes these results as local heuristic checks. A clean result is not a guarantee that the repository is free of vulnerabilities, secrets in all historical objects, or supply-chain risk.

### Changes

Changes is the canonical local review surface. It consolidates the former Working and Review flows and retains:

- Conflict, staged, unstaged and untracked file groups.
- Per-file diff, unified/split display, word-level change highlighting and bounded file preview.
- Stage / unstage paths and selected hunks or lines.
- Selective stash of unstaged hunks and paths.
- File history and blame navigation.
- Commit summary/body, staged-file context and amend workflow.
- Discard confirmation with the repository's saved recovery-patch behavior.

The repository file explorer is available in the left navigation while Changes is active. Diff and staging actions remain backed by the existing Git API and Rust command handlers.

### History

History remains the home for commit graph and commit search. It supports the existing author, message, path, date and changed-content filters, signature status, commit inspection, changed-file navigation, file history/blame, revert, cherry-pick and ordered cherry-pick queue. The existing bisect controls remain part of this history/intelligence toolset.

### Compare

Compare remains a dedicated ref comparison workspace. It supports branch, tag and commit references, merge-base metadata, left/right-only commit counts, changed-file diffs and the ordered cherry-pick queue. The screen uses the existing local Git comparison API; it is not presented as a GitHub cloud compare operation.

### Git Management

Git Management uses an internal section navigator and provides one home for:

- **Branches:** create, switch, rename, upstream configuration, local/remote branch status, merge and protected deletion with backup behavior.
- **Remotes and tags:** add/edit/rename/prune/remove remotes; create annotated or lightweight tags; push tags and delete tags with the existing safety controls.
- **Stashes:** save the working tree with optional untracked files, apply, drop, inspect files and selectively restore chosen stash paths.
- **Worktrees:** add, inspect and safely remove linked working trees.
- **Tasks:** task records associated with branches, worktree paths and optional issue URLs, with active/review/done lifecycle.
- **Submodules:** inspect state and update selected or all submodules.
- **Git LFS:** inspect version/patterns, install local filters, track/untrack patterns, pull and push LFS objects.
- **Conflicts:** inspect base/ours/theirs stages, select a complete stage or edit/save a working resolution, and continue/skip/abort the paused Git operation using its existing safeguards.

Merge controls describe the operation that the backend actually executes: a standard Git merge. Interactive rebase remains a separate, explicit History workflow rather than a misleading alternate merge-strategy selector.

### GitHub

GitHub is the one cloud collaboration workspace. Existing sub-workspaces cover repository listing/creation/clone, branches, issues, pull requests, review submission and reviewer requests, workflow dispatch and Actions run/job/step controls, plus migration planning and verification.

The UI preserves the essential transport boundary:
- GitHub OAuth credentials are handled by the Rust/Keychain flow for cloud REST operations.
- Clone/fetch/pull/push use the user's local Git executable and its configured HTTPS/SSH credential path.
- Signing in to GitHub does not silently change the authentication mechanism for arbitrary Git remotes.

Raw Actions logs and artifact downloads remain delegated to GitHub where the current frontend/backend does not expose a complete in-app stream/download workflow.

### Insights

Insights contains Health & Security and Quality Audit only. GitHub collaboration does not appear a second time here. Findings remain evidence-led, severity-labelled local checks with recommendations. These checks are not represented as a comprehensive CVE, malware, full-history secret, legal-license or SBOM product.

### Recovery Center

Recovery brings together repository backup refs and local recovery patches. A backup can be restored as a new named branch or deliberately deleted. Saved patches can be applied to the currently open repository. Expired recovery items can be pruned according to the configured retention period, after explicit typed confirmation. Applying a patch is followed by a reminder to inspect Changes before committing.

### Activity Journal

Activity Journal presents the latest bounded set of redacted local Git command records, with search, failure-only filtering and periodic refresh. The full JSONL journal remains exportable. Live operations show their current output stream and expose the same backend cancellation action as the bottom status strip.

## Interaction and visual language

The shared design system uses system UI typography and monospaced Git identifiers, quiet neutral surfaces, a restrained blue accent, soft separators, squircle-like controls, compact status pills and consistent focus indicators. Both system/light/dark theme behavior and comfortable/compact density preferences remain available. Reduced-motion preferences are respected. Layouts collapse the navigation/inspector deliberately on smaller windows instead of shrinking the diff into an unusable column.

The shell is designed for a desktop-first working size around 1440 × 900, while supporting narrower Tauri windows through responsive navigation, section tabs and stacked overview cards. It avoids making every item a dashboard card; resource-heavy tools use lists and tables, and the overview is reserved for high-signal repository status.

## Safety and capability boundaries

The redesign does not weaken the existing path authorization, symlink guards, operation locks, backup refs, discard recovery patches, typed destructive confirmations, remote-tip lease check or token-redaction rules. Force push is routed only to the dedicated lease dialog; the ordinary Push form no longer presents an inert force checkbox. Fetch-all and prune options are passed to the fetch command, while fake or unwired options have been removed.

The following capabilities are not implied by the new UI and remain future product work where the backend does not currently provide them: cross-process mutation locks, full PR thread reply/resolution and multi-line suggestions, complete branch-protection/merge-eligibility modeling, full in-app raw Actions log streaming/artifact download, automatic bisect test-command execution, historical secret scanning, complete CVE database analysis, legal licence review and SBOM generation.

## Verification checklist

Before treating the desktop redesign as a release candidate, verify the following in CI and with a real local Tauri build:

1. Typecheck, lint, unit/accessibility tests, production frontend build and bundle budgets.
2. Chromium E2E flows for opening a repository, switching to Changes, staging, committing, discarding with recovery and operation progress/cancellation.
3. Linux and Windows portable Rust engine checks; Apple Silicon workspace verification and macOS app bundle.
4. Manual macOS smoke test of multi-repository tab restoration, inspector resizing, sync remote selection, stash selected-path restore, LFS transfers, conflict continue/abort, guarded force push and Recovery restore.
5. Live GitHub OAuth/Keychain smoke test against a disposable repository for pull-request reviews, reviewer requests and Actions dispatch/rerun/cancel.

Playwright uses the scripted Tauri bridge. It verifies frontend-to-command contracts, but it does not replace live Keychain/OAuth writes or a native macOS application smoke test.
