# Architecture: Git execution and integration boundaries

**Status:** Current implementation guide, reviewed December 24, 2026.

This document describes the boundaries implemented by the current code. The broader product/design draft in [RamaGitInspectorApp.md](../RamaGitInspectorApp.md) is historical and aspirational; [STATUS.md](../STATUS.md) records verified implementation and outstanding work.

## System layers

| Layer | Responsibility | Main locations |
| --- | --- | --- |
| React / TypeScript | Workspace UI, view state, typed service calls, loading and error presentation | `src/`, `src/services/git-api/` |
| Tauri IPC boundary | Exposes commands/events, validates opened repository access, coordinates locks and progress | `src-tauri/src/commands/`, `src-tauri/src/state/`, `src-tauri/src/events.rs` |
| Portable Git engine | Git operations, parsing, validation, typed errors, recovery, repository watcher and process execution | `crates/rama-core/src/` |
| Platform integration | macOS Keychain, OAuth Device Flow, native dialogs and the short-lived Git askpass entry point | `src-tauri/src/github_auth.rs`, `src-tauri/src/github_oauth.rs`, `src-tauri/src/lib.rs` |
| Local Git installation | Performs local and remote Git operations using the user's installed Git executable | resolved by `GitRunner` |

The Tauri shell is deliberately separate from the portable engine. `rama-core` has no dependency on the GUI and can be tested with temporary real Git repositories on Linux and Windows. The shipping desktop application is macOS-first and is built by the Apple Silicon CI job.

## Local Git execution boundary

**Git itself is the source of truth for repository behavior.** Operations that change a repository or remote state are performed by the installed Git executable, including clone, fetch, pull, push, branches, tags, stash, worktrees, submodules and Git LFS commands.

The `GitRunner` in `crates/rama-core/src/runner.rs` is the engine's process boundary:

- Commands are started with an argument array; user input is never interpolated into a shell command string.
- The runner sets non-interactive Git and stable locale/pager environment defaults.
- Per-process environment overrides are supported for credentials and operation-specific behavior; these values are not journaled.
- stdout/stderr are captured, progress is surfaced to callers, cancellation is supported for operations with an operation ID, and exit failures become typed `CoreError` values.
- Each invocation is recorded in the local operation journal with redacted arguments and output summary.

Tauri command handlers should remain thin: authorize the repository, acquire the appropriate mutation lock, call the engine, translate its result to IPC, and emit refresh/progress events. New Git domain behavior belongs in `rama-core`, not in React components or independent shell-command implementations.

## Repository authorization and mutation coordination

`AppContext` keeps a session allow-list of canonical repository paths. A repository must be opened through the application before a command can access it. Command handlers use this authorization boundary rather than trusting a path supplied by the frontend.

Mutations are coordinated through `RepoLocks`. The lock key is derived from the common Git directory, including linked-worktree `.git` files and `commondir` metadata. Mutations across linked worktrees share one in-process async mutex. On Unix (including the macOS desktop target), the same common directory also holds an advisory `flock` file; on Windows it uses a byte-range `LockFileEx` lock on that same file. Separate Rama processes therefore coordinate compound mutations on both supported CI platforms. Other platforms retain process-local coordination and rely on Git's own index/ref lockfiles for individual Git operations.

Destructive or history-rewriting operations should preserve a recovery path where applicable. Use the backup-ref and recovery-patch facilities rather than silently replacing or discarding user work.

## GitHub cloud collaboration versus Git remote transport

These are separate channels and must stay separate.

### GitHub cloud API

The GitHub workspace uses OAuth Device Flow for cloud collaboration (repository, pull request, PR review files/comments/submissions, requested reviewers, issue, branch, workflow and Actions job/step data). The Rust service exchanges device codes and makes authenticated HTTP requests. Access and refresh tokens are kept in the macOS Keychain under the app's service/accounts; raw tokens must never be returned to the frontend or written to browser storage, settings, Git configuration, command arguments or logs.

This is an OAuth client flow, not a GitHub App installation model. GitHub still evaluates the signed-in account's repository/organization permissions and the granted scopes; a connected account does not imply administrator rights to every repository.

### Local Git remote operations

Remote clone/fetch/pull/push and related Git transport continue to execute through the local Git executable. Authentication follows the remote's local transport:

- GitHub HTTPS remotes on `github.com` may receive a per-process `GIT_ASKPASS` helper. The helper reads the OAuth token from Keychain only when Git requests a credential and only serves a prompt for the exact GitHub host.
- SSH remotes continue through the user's SSH agent and SSH configuration.
- Other hosts continue through the machine's configured credential helper or SSH setup.

Do not put a token in a remote URL, Git config, command-line argument, log entry or frontend state. Do not route Git data-plane operations through a hosted API proxy. The application should reflect the local repository/remote state and report authorization failures returned by Git instead of inferring that a GitHub REST permission guarantees a successful Git push.

## Repository intelligence additions

- Git bisect is implemented in `rama-core::bisect` and uses Git's native bisect metadata. The UI requires explicit good/bad/skip decisions; it does not run test commands automatically.
- Worktree task metadata is stored below the Git common directory in `rama/tasks.json`, making it visible from linked worktrees. Git remains authoritative for worktree lifecycle and refuses removal when the worktree is dirty.
- Repository quality findings include bounded recent-history credential-pattern checks (path-only output; matched secret values are never returned), as well as local policy checks. They remain heuristic and are not a comprehensive CVE scanner, full-history secret scanner, license legal analysis or SBOM generator. Workflow warnings include broad write permissions, `pull_request_target`, and action references that are not pinned to a commit SHA.
- Conflict selection may restore stage 1 (base), stage 2 (ours), or stage 3 (theirs). File writes continue through path and symlink validation.

## Progress, cancellation, refresh and diagnostics

Long-running commands use operation IDs and progress callbacks so the frontend can show activity and request cancellation. After mutations, command handlers emit repository-change events to invalidate or refresh dependent frontend data. Diagnostic output comes from the local redacted journal; credentials and credential-bearing URLs must remain redacted.

## Test and verification boundaries

- `cargo test -p rama-core --all-targets` runs portable-engine unit and real-Git integration tests using temporary repositories.
- The Linux and Windows CI lanes run formatting, Clippy with warnings denied, and the portable-engine suite. Windows fixtures use deterministic Git line-ending configuration so tests validate behavior rather than host autocrlf defaults.
- Vitest and axe-core cover frontend units and accessibility; Playwright runs the frontend against a scripted Tauri bridge. Those tests do not prove live GitHub authorization.
- The Apple Silicon CI lane verifies the complete Rust workspace and builds/packages the Tauri app.
- OAuth Device Flow, macOS Keychain persistence, GitHub HTTPS askpass and real packaged-app behavior still require a manual smoke test on macOS with a dedicated test account and repository.

## Change checklist

Before adding or changing a repository integration, verify that it:

1. Uses typed service/IPC contracts and keeps business behavior out of React.
2. Enforces repository authorization and mutation serialization where relevant.
3. Uses Git argument arrays and validates paths, refs, remotes and user-controlled strings.
4. Keeps cloud API credentials separate from local Git transport configuration.
5. Redacts sensitive values from errors, progress and journal output.
6. Adds regression tests against temporary real Git repositories for Git behavior and mocked service tests for cloud API/UI behavior.
7. Updates this guide and [STATUS.md](../STATUS.md) when architecture or verification status changes.
