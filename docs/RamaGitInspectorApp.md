# Rama Git Inspector: Full Design Plan

> **Document status:** Historical planning draft, not a current implementation specification. It records the original product direction and includes aspirational features and decisions that may not match the code today. Use [STATUS.md](STATUS.md) for implementation and verification state, and [architecture/git-boundary.md](architecture/git-boundary.md) for the current execution, security and integration boundaries.
>
> **Current GitHub design:** GitHub cloud collaboration uses OAuth Device Flow from the Rust backend with tokens held in macOS Keychain. This is not a GitHub App installation flow. Git clone/fetch/pull/push and related remote operations continue through the local Git executable, using the machine's SSH or credential-helper configuration, with a Keychain-backed askpass helper for GitHub HTTPS where configured.

**Status:** Planning draft
**Platform:** macOS (native desktop), with Linux and Windows kept possible
**Stack:** Tauri 2, Rust backend, React 18, TypeScript

---

## 1. Product Vision

Rama Git Inspector is a native, local-first Git and GitHub repository manager. It gives developers an inspector-style workspace where a repository's state, history, branches, remotes, and GitHub connection feel like linked views of one object.

### Core principles

1. **Local-first.** The app is fully useful offline and without a GitHub account. GitHub is an integration, not a dependency.
2. **Git safety before convenience.** Destructive actions are confirmed, explained, and reversible wherever possible.
3. **Git-faithful behavior.** Results should match what the terminal `git` would produce. The app is a window onto Git, not a reimplementation of it.
4. **Inspection first.** Information is discoverable without deep navigation. State is always visible.
5. **Working at every stage.** Each development stage ends in a usable application.

### Non-goals (v1)

- Hosting or code review (no pull request authoring beyond opening a browser)
- Issue tracking, CI dashboards, or Git hosting features beyond repository creation and migration
- Windows and Linux builds as shipping targets (designed for, not prioritized)
- Built-in terminal emulator (the app runs Git commands, but is not a shell)

---

## 2. Architecture

### 2.1 Layers

| Layer | Responsibility |
|---|---|
| React frontend | Workspace UI, state, command palette, diff rendering |
| Typed IPC (Tauri commands and events) | Request/response, progress streaming, cancellation |
| Rust services | Repository, status, diff, history, branch, remote, commit, stash, tag, worktree, sync, GitHub |
| Git execution | Installed Git CLI (primary for mutations), `git2` (structured read-only inspection) |
| Platform | Keychain, filesystem, SSH agent, credential helpers, network |

### 2.2 The Git execution boundary (written rule)

To prevent the two Git backends from drifting apart, the following rule is binding:

- **Mutations always go through the Git CLI.** Commit, merge, rebase, reset, push, fetch, stash, tag, worktree changes, and config writes. Behavior then matches the terminal exactly, including hooks, signing, and credential helpers.
- **Read-only inspection may use `git2`** when it needs structured data quickly, for example ref enumeration or commit graph walks for large histories.
- **Any read used to make a decision before a mutation must come from the CLI** so the app and the command it runs agree on state.
- **Parsing is machine-format only.** Use `git status --porcelain=v2 -z`, `git for-each-ref --format=...` with NUL separators, `git log -z` with explicit formats, and `git diff --raw`/`--numstat` as appropriate. Human-readable output is never scraped.
- **All commands use argument arrays**, never shell strings. Environment is set explicitly (`GIT_TERMINAL_PROMPT=0` for non-interactive operations, locale set to `C` for parseable messages where needed).

### 2.3 Process management

- A single `GitRunner` service owns process spawning, timeouts, cancellation, and output capture.
- Every invocation gets an operation ID, a working directory, a redacted argument list for logging, and exit status.
- Long operations (clone, fetch, push) stream progress from stderr, which Git uses for progress, to the frontend as events.
- Cancellation sends a signal to the process group and reports a clean "cancelled" state rather than a generic error.
- Concurrency per repository is serialized for mutations. Read operations may run in parallel. A per-repo lock prevents two write operations from racing.

### 2.4 Error model

- Every backend error is a typed enum with: `kind`, `message` (plain language), `details` (raw stderr, redacted), `suggested_actions`, and `recoverable: bool`.
- A translation layer maps known stderr patterns to plain-language explanations (see Section 6.4).
- The frontend never displays raw stderr as the primary message.

### 2.5 Frontend architecture

- **State:** Zustand for UI state (layout, selection, panel sizes, open dialogs). TanStack Query for data fetched from the backend, with cache keys per repository and invalidation driven by backend events.
- **Repository watcher:** A filesystem watcher (on `.git/` and the working tree, debounced) emits `repo-changed` events so the UI refreshes without polling.
- **Diff rendering:** Monaco for full-file editing and conflict resolution. A specialized, virtualized diff component for large diffs, since Monaco is heavy for thousands of hunks.
- **Virtualization:** For file lists, commit lists, and branch lists above a threshold.
- **Testing:** Vitest and React Testing Library for components, Playwright for end-to-end flows.

### 2.6 Security

- Git commands use argument arrays only.
- The GitHub token is stored in the OS keychain through the Rust `keyring` crate. It is never written to JSON settings, browser storage, repository config, or logs.
- Logs redact URLs with embedded credentials and any token-shaped strings.
- The Tauri capability set is minimal: file dialog, filesystem access scoped to user-selected repositories, and the app's own commands.
- The app never executes repository-provided scripts itself. Hooks run only because Git runs them, and the app discloses that (see Section 6.7).

---

## 3. Information Architecture and Workspace

### 3.1 Layout

The main window has a context bar and a main body with a left navigation sidebar, a central work area, and a toggleable right inspector.

| Region | Contents |
|---|---|
| Context bar (top) | Repository switcher, current branch, upstream and ahead/behind, sync state, command palette trigger, global search |
| Left sidebar (navigation) | Branches (local, remote), tags, stashes, remotes, worktrees, submodules. Read-only map with context-menu actions. |
| Central area (mode-based) | One of three modes: **Working** (changes and staging), **History** (graph and commit detail), **Compare** (any two refs or worktree vs. ref) |
| Right inspector (toggleable) | Repository metadata, configuration (effective values and their source), GitHub connection, hook and signing status for selection |

Panels are resizable, collapsible, and independently scrollable. Layout persists per repository and globally.

### 3.2 Modes instead of simultaneous panels

The central area switches between modes rather than showing changes and history side by side. This keeps the interface usable on a laptop screen.

- **Working mode:** Staged and unstaged file lists, diff viewer, staging controls, commit message composer, conflict state banner when applicable.
- **History mode:** Commit graph (virtualized), commit detail (metadata, signature status, changed files), file-history view.
- **Compare mode:** Choose two endpoints (branch, tag, commit, or worktree). Shows a file-level summary first, then hunks on drill-down.

### 3.3 Command palette

The command palette is the primary way to reach any action. It supports:

- Fuzzy search over commands, branches, tags, commits (by subject and hash), and files
- Parameter prompts for commands that need a target
- Recently used commands
- Showing the underlying Git command in a details line (helps users learn Git)

### 3.4 Keyboard

- A documented shortcut map, viewable in the app and in the README
- Full keyboard navigation of lists and the diff viewer
- Shortcuts are configurable and conflicts are detected

---

## 4. Feature Specification

### 4.1 Repository management

- Open a folder via the native picker. Validate it is a Git repository, bare repository, or linked worktree.
- Initialize a new repository (with optional initial commit, disclosed).
- Recent repositories list with pinning.
- Repository health dashboard (see 4.13).
- Handles: empty directories, non-Git directories (offered initialization), bare repositories (read-only view with clear limits), linked worktrees (shown as a relationship to their main repository), submodules (see 4.11), and repositories in protected folders (Full Disk Access guidance).

### 4.2 Status and staging

- Working-tree status with staged, unstaged, untracked, ignored (optional), and conflicted categories.
- Stage and unstage at file level, hunk level, and line level.
- **Partial staging implementation:** The frontend builds a selection of hunks and lines in the diff model. The backend regenerates a patch containing only the selected changes and applies it to the index with `git apply --cached` (with `--recount` and appropriate context handling). The result is re-read from the CLI before display.
- Discard changes at file, hunk, and line level, with confirmation and backup (see 5.2).
- Renames, copies, and type changes are represented correctly from porcelain v2 output.
- Binary files show metadata and size change, not a text diff.
- Unusual filenames (spaces, newlines, non-ASCII, quoting) are handled through NUL-separated output.

### 4.3 Diff viewer

- Unified and side-by-side views.
- Whitespace options (ignore, show), word-level highlighting.
- Large diffs: virtualized hunk rendering, lazy loading of file content, a size threshold that asks before rendering very large files.
- Syntax highlighting using a lightweight highlighter for large files and Monaco for editing.
- Line-level selection for staging, and copy with context.

### 4.4 Commits

- Commit with message composer: subject length guidance, body wrapping, co-author trailers, template from `commit.template`, and respect for `commit.gpgSign` and hooks.
- Amend, with a warning when the commit has been pushed.
- Revert and cherry-pick, with conflict handling (see 4.8).
- Commit signing status per commit (see 4.14).
- Hook awareness: detected `pre-commit` and `commit-msg` hooks are listed, and hook failures are shown with their full output and explanation.

### 4.5 History

- Virtualized commit graph with lanes, merge indicators, and decoration (branches, tags, HEAD, remotes).
- Search by subject, author, hash, path, and content (`git log -S` and `-G`, run in the background with progress).
- Commit detail: metadata, parents, changed files, signature, and the commit's diff.
- File history (`git log --follow`) and blame, with blame ignore-revs support.
- Filters: author, date range, path, branch.

### 4.6 Branches

- Create from any ref, checkout (with dirty-tree handling, see 5.3), rename, delete (with merge check), and set upstream.
- Local and remote branch lists with tracking information.
- Detached HEAD detection with a clear banner and a one-click "create branch here."
- Merge and rebase with a plan preview. Rebase interactive mode is supported through a guided editor for pick, reword, squash, fixup, drop, and reorder, which writes a todo list and runs through Git's own sequence editor mechanism.
- Abort, continue, and skip for in-progress merges, rebases, cherry-picks, and reverts.

### 4.7 Remotes

- List, add, edit URL, rename, remove.
- Show fetch and push URLs separately (`pushurl` support).
- Fetch all, prune, and per-remote fetch.
- Remote tracking branch cleanup for branches removed upstream.
- Credential-aware: HTTPS through credential helpers, SSH through the user's agent and config. The app respects existing SSH configuration and does not overwrite it.

### 4.8 Conflicts

- Conflict state is detected from porcelain v2 and surfaced in the context bar and working mode.
- **Conflict assistant** (per-hunk resolution): For each conflict block, the user chooses "take ours," "take theirs," "take both," or "edit," with a live preview of the resulting file and a remaining-conflicts count.
- Markers are parsed from the file as written and the result is written back through the working tree, then staged.
- Binary and delete/modify conflicts are handled with explicit choose-side actions.
- Rerere (`rerere.enabled`) status is shown when enabled.

### 4.9 Stashes

- Save (with message, optionally including untracked and ignored files), list, inspect (diff of the stash), apply, pop, drop, and branch from stash.
- Partial stash (selected hunks) through the same patch pipeline as partial staging.
- Confirmation before drop, with recovery through `git stash` reflog guidance.

### 4.10 Tags

- Lightweight and annotated tag creation, listing, and inspection.
- Signed tags when signing is configured.
- Push and delete, local and remote, with clear confirmation for remote deletion.

### 4.11 Worktrees and submodules

**Worktrees**
- List, add (existing or new branch), remove, lock, unlock, and prune.
- Open a worktree as its own repository context in the switcher.
- Shows which branches are checked out where, to explain "branch already checked out" errors.

**Submodules**
- List with path, commit pointer, and status (clean, modified, uninitialized, dirty content).
- Init, update, and sync. Recursive operations are optional and explained.
- Shows submodule changes in working mode as a distinct category.

### 4.12 Sync: clone, fetch, pull, push

- **Clone:** URL input (HTTPS or SSH), destination picker, depth and filter options (shallow, partial clone) with clear explanation of their limits, progress streaming, and cancellation with cleanup of the partial directory.
- **Fetch:** Per remote or all, with prune option and progress.
- **Pull:** Strategy selection (merge, rebase, fast-forward only), with the default taken from the user's Git config. Shows incoming commits before applying.
- **Push:** Target remote and branch, set upstream, force options. Force push uses `--force-with-lease` only, and requires explicit confirmation with the expected remote SHA shown. Plain `--force` is not offered.
- **Progress:** Stage-level progress from Git's stderr (counting, compressing, writing, receiving, resolving), a determinate bar when available, and elapsed time.
- **Cancellation:** Available for all network operations, with the outcome stated (what was and was not transferred).
- **Recovery:** Failed network operations leave the repository in a known state. The app reports whether refs changed and offers to retry.

### 4.13 Repository health dashboard

A landing view per repository showing:
- Last fetch time and whether remote tracking is stale
- Ahead and behind counts across all local branches
- Stale branches (no commits in a configurable period, merged into the default branch)
- Large files in history and untracked large files
- Missing common `.gitignore` entries (detected by simple pattern checks, labeled as suggestions)
- Uncommitted work summary and stash count
- Hook and signing configuration summary

### 4.14 Signing and hooks

- Detects GPG and SSH signing configuration (`gpg.format`, `user.signingkey`) and shows whether it is usable.
- Per-commit signature status in history, using `git log --show-signature` parsing.
- Hooks are listed from `core.hooksPath` or `.git/hooks`. Non-sample hooks are shown with their name. The app states clearly that hooks are repository code and run when Git runs them.

### 4.15 Compare

- Endpoints: branch, tag, commit, or worktree.
- File-level summary first (added, modified, deleted, renamed, counts), then per-file diff.
- "Show commits only on the left/right" summary.
- Share-able link (copies the comparison as a `git diff` command for the terminal).

### 4.16 Inspector panel

- **Repository:** Path, default branch, HEAD, object database size, number of refs, and remotes.
- **Configuration:** Effective values for key settings (user identity, signing, autocrlf, default branch, pull strategy, credential helper), each with its source (system, global, local, includeIf, repository). Shows the file that defines each value.
- **Identity:** Which name and email will be used, with a warning when identity differs across scopes.
- **GitHub:** Connected account, repository linked to this clone, remote alignment status.

---

## 5. Safety System

### 5.1 Backup refs (the safety net)

Before any history-rewriting or destructive operation (rebase, reset, amend of a pushed commit, branch deletion, stash drop, discard), the app writes a backup ref:

- Ref namespace: `refs/inspector/backups/<operation-id>/<name>`
- Hidden from normal branch listings and ignored by `git gc` until the user removes them, through the reflog-equivalent "Recovery" view.
- Backups are listed under a Recovery panel with the operation, timestamp, and one-click restore (which creates a branch at the backup commit).
- Retention: configurable, default 30 days, with a warning before automatic pruning.

This goes beyond "recoverable workflows" by making recovery explicit and visible.

### 5.2 Discard protection

- Discarding file or hunk changes first saves the discarded content as a patch file in the app's recovery folder, with timestamp and repository identifier.
- Patches are listed in the Recovery panel for restore.

### 5.3 Dirty tree handling

When a branch switch would overwrite local changes, the app offers:
1. Stash the changes, switch, and offer to pop
2. Carry the changes across (where Git allows)
3. Cancel

The default is never silent data loss. Git's own refusal is shown with an explanation.

### 5.4 Confirmation system

- Destructive actions use a consistent dialog pattern: what will change, what will be lost, what can be recovered, and the exact Git command (collapsed by default).
- Typing the branch or remote name is required for deleting a remote branch or the GitHub repository reference.
- Force-with-lease confirmation shows the remote SHA the lease expects.

### 5.5 Operation journal

- Every Git command the app runs is recorded: time, repository, redacted arguments, duration, exit code, and first lines of output.
- Journal is viewable and exportable. It stays local.
- Used for support, debugging, and to answer "what did the app just do?"

---

## 6. Error Handling and Guidance

### 6.1 Principles

- State what happened, why, and what to do next, in that order.
- Never blame the user. Explain Git's behavior.
- Show raw output on request, not by default.

### 6.2 Explain-this-error

A mapping table from stderr patterns to explanations and actions. Examples:

| Pattern (summary) | Explanation | Suggested action |
|---|---|---|
| non-fast-forward rejection | Remote has commits you do not have | Fetch, then pull or rebase |
| no upstream configured | Branch is not tracking a remote branch | Set upstream |
| detached HEAD | Commits you make are not on a branch | Create a branch here |
| authentication failed | Credentials missing or rejected | Check credential helper or SSH key |
| Permission denied (publickey) | SSH key not offered | Show key status and agent check |
| would be overwritten by checkout | Local changes conflict with target | Stash, carry, or cancel |
| pre-commit hook failed | A repository hook rejected the commit | Show hook output |
| branch is checked out at | Worktree conflict | Open that worktree |
| remote rejected: GH006 / protected branch | Branch protection on GitHub | Open the rule or use a PR workflow |

### 6.3 Hook failures

Hook output is shown in full, labeled with the hook name, and the commit or push is not retried automatically.

### 6.4 Network errors

Categorized as: DNS, TLS, timeout, authentication, permission, rate limit, and remote-side error. Each has distinct guidance. Retry is offered with a backoff description.

---

## 7. GitHub Integration

### 7.1 Authentication model (decision)

**Recommended:** GitHub App with device flow for user authorization.

- Fine-grained, per-installation permissions, instead of broad OAuth scopes
- User tokens expire and refresh, reducing long-lived credential risk
- Device flow requires no embedded client secret, which suits a distributed desktop app
- Permissions are requested at the minimum level for each feature (repository creation, administration where needed for migration)

**Fallback:** Fine-grained personal access token, entered once, stored in the keychain, with the required permissions listed and validated on entry.

Classic OAuth apps are not used.

### 7.2 Account validation

After authentication the app:
- Fetches the authenticated user and lists available owners (personal account and organizations where the user can create repositories)
- Checks effective permissions for the chosen owner before the migration wizard proceeds
- Detects organization restrictions (for example, repository creation disabled for members) and explains them

### 7.3 Repository creation

- Owner selection (personal or organization)
- Name validation against GitHub rules and existing names
- Visibility (private by default)
- Options: description, default branch name, and whether to add a README, `.gitignore`, or license. **Default is none, so the remote stays empty.**
- Creation through the REST API. Errors are mapped to plain-language explanations.

### 7.4 Migration workflow (wizard)

A wizard with a persistent summary sidebar showing decisions so far (account, repository name, remote strategy, refs selected, backup decision).

1. **Connect.** Authenticate and validate account and permissions.
2. **Choose owner.** Personal account or organization.
3. **Configure repository.** Name, visibility, description, default branch.
4. **Create empty repository.** Default. Optional initialization is explicitly disclosed as adding an unrelated history.
5. **Remote strategy.** Choose one:
   - Replace `origin` URL
   - Add a new remote (for example `github`) and keep `origin`
   - Rename the existing `origin` to a backup name and add GitHub as `origin`
6. **Backup previous remote URL.** Stored in local Git config as a note and shown in the summary. Optional but recommended by default.
7. **Select refs.** Branches and tags to push, with the default being all local branches and tags. Each ref shows whether it is new to GitHub, behind, or diverged.
8. **Dry run.** Shows exactly what will be pushed, what will be skipped, and the resulting remote state. Uses `git push --dry-run` where possible and a read-only comparison otherwise.
9. **Push.** Branches and tags, with progress, cancellation, and recovery reporting.
10. **Verify.** Confirms the GitHub repository exists, default branch matches, pushed refs match local SHAs, and tags are present. Reports mismatches and offers next steps.

### 7.5 Divergent histories

When the new GitHub repository already has content (for example, created with a README), the wizard detects unrelated histories and offers:
- Push to a new branch name
- Fetch and rebase the local branch on the remote (explained, with backup ref)
- Cancel and reconsider

Force push is never a default. It is offered only with an explicit confirmation and lease.

### 7.6 Ongoing sync

- Shows whether the local clone's GitHub remote is aligned, behind, or diverged
- Opens the repository in the browser
- Lists pull requests as links only (no in-app PR authoring in v1)

### 7.7 Rate limits and offline behavior

- GitHub calls are optional and cached. When offline, GitHub panels show a clear offline state, and all local functions remain available.
- Rate-limit responses display reset time.

---

## 8. Data Storage

| Data | Location | Notes |
|---|---|---|
| GitHub token | OS keychain | Via `keyring` crate |
| Recent repositories, pins | App data directory (JSON) | No secrets |
| Layout and preferences | App data directory (JSON) | Versioned schema |
| Operation journal | App data directory (SQLite or JSON lines) | Rotated, size-capped, redacted |
| Recovery patches | App data directory | Pruned by retention setting |
| Backup refs | Inside each repository (`refs/inspector/`) | Part of the repository, which is intended |
| Migration remote backup note | Repository local config | Only the previous URL, redacted |

No repository content is sent anywhere by the app. No telemetry by default.

---

## 9. Testing Strategy

### 9.1 Principles

- Test against real temporary Git repositories, not mocks, for all Git behavior.
- GitHub API behavior is tested with recorded and mocked HTTP responses.
- Every destructive operation has a test that verifies the backup ref or recovery patch exists.

### 9.2 Git integration test matrix

- Empty directory, non-Git directory, standard repository, bare repository, linked worktree, submodule
- Large repository (generated thousands of files) and large history
- Renames, copies, binary files, symlinks, unusual filenames (spaces, newlines, quotes, non-ASCII)
- Conflicting merges and rebases, including binary and delete/modify conflicts
- Partial staging correctness: staged result equals the selected patch, verified against `git diff --cached`
- Dirty working tree during branch switch
- Detached HEAD, missing upstream, diverged branches
- Hooks that pass, fail, and modify files
- Signed commits with GPG and SSH formats (test keys generated per run)
- Line endings and `core.autocrlf` variants

### 9.3 Network tests

- Local bare repositories as remotes for fetch, pull, push, and clone
- Simulated failures: authentication rejection, interrupted transfer, cancelled push
- Force-with-lease rejection when the remote moved

### 9.4 GitHub tests

- Mocked responses for owner listing, permission checks, creation, validation errors, rate limits, and organization restrictions
- Contract tests against recorded responses, updated periodically

### 9.5 Frontend tests

- Vitest and React Testing Library for components, stores, and command palette
- Playwright end-to-end flows: open repository, stage partial hunk, commit, branch switch with dirty tree, conflict resolution, migration wizard using a mocked GitHub API and local bare remote

### 9.6 Performance benchmarks

- Status on repositories with 10,000 changed files
- History graph on repositories with 500,000 commits (virtualized rendering under a defined frame budget)
- Diff rendering on multi-megabyte files

### 9.7 Quality gates

- All Rust and TypeScript tests green
- No new clippy warnings and no TypeScript errors
- Integration tests for every Git operation exposed in the UI
- Accessibility audit (axe) on main screens

---

## 10. Accessibility and Internationalization

- Full keyboard operation of all panels and dialogs
- Screen reader labels for graph, diff, and file list. Diff changes announced by line count, not per line.
- Respects system text size and reduced motion
- Color is never the only indicator (status uses icons and text)
- Strings externalized from the start, with English first. Git messages are shown as Git produces them.

---

## 11. macOS Platform Requirements

- **Packaging:** Tauri bundle for macOS, universal binary (Apple silicon and Intel)
- **Code signing and notarization:** Required for distribution. Hardened runtime with entitlements limited to what is needed.
- **Auto-update:** Tauri updater with signed update manifests
- **Full Disk Access:** Detection of permission failures in protected folders (Desktop, Documents, Downloads, external volumes) with guidance and a link to the settings pane
- **Finder integration:** "Open in Rama Git Inspector" from Finder context menu (via a Finder Sync or Services entry; scope to be confirmed)
- **Menus:** Native application menu with standard shortcuts
- **Dock and notifications:** Badge or notification for completed long-running operations when the app is backgrounded

---

## 12. Settings

- General: default branch name for new repositories, default pull strategy display, confirmation preferences
- Git: show effective configuration, identity warning threshold
- Appearance: theme (system, light, dark), diff colors, font
- Safety: backup ref retention, recovery patch retention, confirm-destructive level
- Journal: enable, retention, export
- GitHub: account, sign out, default owner
- Advanced: performance thresholds (large diff size, virtualization), experimental flags

---

## 13. Distribution and Governance

- **License:** To be decided. Verify the licenses of all dependencies, especially the diff and editor components.
- **Naming:** Check trademark availability for "Rama Git Inspector" and for the Git and GitHub marks. The app must not imply affiliation with GitHub or the Git project. Use GitHub's and Git's names only descriptively.
- **Privacy statement:** Written before first release. States that no repository content is transmitted, what the GitHub integration sends and stores, and that telemetry is off by default.
- **Support:** In-app journal export as the first support tool, plus a documented bug report template.
- **Versioning:** Semantic versioning. Settings and journal schemas are versioned with migrations.

---

## 14. Roadmap

Each stage ends with a working application.

### Stage 0: Decisions and spikes (before coding)
- Ratify the CLI boundary rule (2.2)
- GitHub App registration and device-flow spike
- Partial staging spike: hunk and line selection, patch regeneration, `git apply --cached` round trip
- Conflict assistant spike on real conflict files
- Define the MVP cut line (see Section 15)

### Stage 1: Foundation
- Tauri 2, React 18, TypeScript, Rust scaffold with CI
- Native folder picker, repository validation, recent repositories
- Typed IPC pattern, error model, `GitRunner` with logging and cancellation
- Journal skeleton

### Stage 2: Read-only inspector
- Workspace layout, context bar, sidebar, inspector panel
- Status (porcelain v2), diff viewer (unified), history (virtualized graph), commit detail
- Branches, remotes, tags, stashes, worktrees, submodules (read-only)
- Repository metadata and effective configuration
- Filesystem watcher and refresh

### Stage 3: Local write operations
- Staging: file, hunk, line (partial staging pipeline)
- Discard with recovery patches
- Commit, amend, hook handling
- Branch: create, checkout (dirty-tree flow), rename, delete, set upstream
- Merge, rebase (including interactive guided editor), abort, continue, skip
- Conflict assistant
- Tags, stashes (including partial), worktree management, reset, revert, cherry-pick
- Backup refs and Recovery panel
- Compare mode
- Command palette

### Stage 4: Network synchronization
- Clone (HTTPS and SSH), with shallow and partial options
- Fetch, pull, push, force-with-lease
- Progress streaming and cancellation
- Remote management
- Network error categorization and recovery reporting

### Stage 5: GitHub integration and migration
- Device flow authentication, keychain storage, sign-out
- Account and owner validation, permission checks
- Repository creation (empty by default)
- Migration wizard: remote strategy, backup, ref selection, dry run, push, verify
- Divergent-history handling
- Ongoing alignment status and browser links

### Stage 6: Quality, refinement, and packaging
- Performance benchmarks and optimization
- Keyboard map, accessibility audit, native menus
- Settings and preferences
- Repository health dashboard
- Signing status and hook awareness polish
- Code signing, notarization, auto-update, Finder integration
- Documentation: README, user guide, shortcut reference, privacy statement

---

## 15. MVP Cut Line

The first shippable version includes:

- Stages 1 and 2 in full
- Stage 3: staging (file and hunk, with line-level deferred), commit, branch create/checkout/delete, merge and abort, tags, backup refs, command palette
- Stage 4: fetch, pull (fast-forward and merge), push (no force), clone over HTTPS and SSH
- Stage 5: GitHub device flow, empty repository creation, migration wizard without divergent-history resolution (divergent case blocked with explanation)

Deferred beyond MVP:
- Interactive rebase editor, conflict assistant, line-level staging, partial stash
- Worktree and submodule write operations
- Force-with-lease UI
- Repository health dashboard
- Finder integration
- Signing status UI

---

## 16. Key Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Partial staging correctness | Wrong content committed | Spike early; verify against `git diff --cached` in tests |
| Conflict assistant complexity | Corrupted merged files | Write only after explicit confirmation; backup each file before write |
| Two Git backends drifting | Inconsistent results | CLI boundary rule; `git2` for read-only only |
| Git version differences | Behavior or flag mismatch | Detect Git version at startup; set minimum supported version; test against two versions |
| Large repository performance | Slow UI | Virtualization, background operations, thresholds |
| GitHub API changes or permission rules | Migration failures | Contract tests; plain-language mapping; dry run |
| Keychain and credential edge cases | Auth failures | Clear diagnostics; credential helper respect |
| Scope creep | Delayed release | MVP cut line; stage gates |
| Trademark or naming conflict | Rebrand cost | Trademark check in Stage 0 |
| Destructive operation bugs | Data loss | Backup refs, recovery patches, mandatory tests for each destructive path |

---

## 17. Open Decisions

1. Final GitHub App registration and permission set
2. License selection
3. Diff viewer library (Monaco for editing, specialized component for diffs) confirmed by spike
4. Minimum supported Git version
5. Journal storage format (SQLite vs. JSON lines)
6. Finder integration approach (Finder Sync extension vs. Services)
7. Whether force-with-lease ships in MVP or after
8. Telemetry: confirm off by default and whether any opt-in exists
9. Backup ref retention default (proposed: 30 days)
10. Name clearance for "Rama Git Inspector"

---

## 18. Definition of Done (per feature)

A feature is complete when:

- Backend operation implemented in the CLI (or `git2` for read-only) with typed errors
- Frontend integrated, with loading, empty, error, and offline states
- Integration tests against real repositories pass
- Destructive paths create backup refs or recovery patches and have tests proving it
- Keyboard access and accessibility labels are present
- Journal records the operation with redacted arguments
- Documentation updated (user-facing and, where relevant, developer-facing)
