/**
 * A scripted stand-in for the Tauri backend, injected before the app loads.
 * It answers the same command names with the same shapes as the Rust layer, and
 * records every call so specs can assert on what the UI asked for.
 *
 * It is a function body serialized into the page, so it must not close over
 * anything from this file.
 */
export function installMockBackend(): void {
  type Entry = { path: string; staged: string | null; unstaged: string | null; untracked: boolean; conflicted: boolean; submodule: boolean; orig_path: null };
  const state = {
    repo: "/mock/demo",
    staged: [] as Entry[],
    unstaged: [
      { path: "src/app.ts", staged: null, unstaged: "modified", untracked: false, conflicted: false, submodule: false, orig_path: null },
    ] as Entry[],
    operation: null as null | { kind: string; current: number | null; total: number | null; conflicts: number; can_skip: boolean },
    stashes: [] as { index: number; name: string; subject: string }[],
    commits: [{ sha: "abc1234abc1234abc1234abc1234abc1234abc12", short_sha: "abc1234", parents: [], author_name: "Dev", author_email: "d@example.com", author_unix: 1700000000, refs: ["main"], signature: "N", subject: "Initial commit" }],
    calls: [] as { cmd: string; args: unknown }[],
    unhandled: [] as string[],
    githubAuthUser: { login: "octo", id: 1, name: "Octo User", avatar_url: null } as null | { login: string; id: number; name: string; avatar_url: null },
  };
  const status = () => ({
    branch: { oid: "abc1234", head: "main", upstream: null, ahead: 0, behind: 0 },
    staged: state.staged,
    unstaged: state.unstaged,
    untracked: [],
    conflicted: [],
    in_progress: { merge: state.operation?.kind === "merge", rebase: state.operation?.kind === "rebase", cherry_pick: false, revert: false },
    clean: state.staged.length === 0 && state.unstaged.length === 0,
  });
  const repoInfo = () => ({
    path: state.repo, name: "demo", kind: "normal", git_dir: state.repo + "/.git", common_dir: state.repo + "/.git",
    head_branch: "main", head_oid: "abc1234", unborn: false, detached: false, read_only: false,
  });
  const diff = (path: string) => [{
    path, old_path: null, is_binary: false, is_new: false, is_deleted: false, is_rename: false,
    hunks: [{
      index: 0, header: "@@ -1,2 +1,2 @@", old_start: 1, old_lines: 2, new_start: 1, new_lines: 2, additions: 1, deletions: 1, raw: "",
      lines: [
        { kind: "context", old_no: 1, new_no: 1, text: "import a" },
        { kind: "remove", old_no: 2, new_no: null, text: "const count = 1;" },
        { kind: "add", old_no: null, new_no: 2, text: "const total = 1;" },
      ],
    }],
  }];
  const branches = [{ name: "main", full_name: "refs/heads/main", is_remote: false, is_current: true, oid: "abc1234", upstream: null, ahead: 0, behind: 0, gone: false, committed_unix: 1700000000, subject: "Initial commit" }];
  const answers: Record<string, (args: any) => unknown> = {
    get_status: () => status(),
    open_repository: () => repoInfo(),
    recent_repositories: () => [],
    effective_config: () => [],
    commit_log: () => state.commits,
    list_branches: () => branches,
    list_remotes: () => [],
    list_tags: () => [],
    list_stashes: () => state.stashes,
    operation_status: () => state.operation ?? { kind: null, current: null, total: null, conflicts: 0, can_skip: false },
    operation_continue: () => { state.operation = null; return null; },
    operation_skip: () => { state.operation = null; return null; },
    stash_files: () => ["src/app.ts", "src/lib.ts"],
    stash_apply_paths: () => null,
    list_worktrees: () => [],
    list_backups: () => [],
    list_recovery_patches: () => [],
    journal_recent: () => [],
    submodules_list: () => [],
    lfs_status: () => ({ installed: false, version: null, patterns: [], tracked_files: null }),
    git_environment: () => ({ installed: true, version: "git version 2.43.0", supported: true, minimum: "2.31.0", message: "ok" }),
    watch_repository: () => null,
    unwatch_repository: () => null,
    diff_file: ({ path }: { path: string }) => diff(path),
    stage_paths: ({ paths }: { paths: string[] }) => {
      for (const p of paths) {
        const e = state.unstaged.find((x) => x.path === p);
        if (e) { state.unstaged = state.unstaged.filter((x) => x !== e); state.staged.push({ ...e, staged: "modified", unstaged: null }); }
      }
      return null;
    },
    stash_hunks: ({ repo, path, hunkIndices, message }: {
      repo: string; path: string; hunkIndices: number[]; message: string | null;
    }) => {
      state.stashes.unshift({
        index: 0,
        name: "stash@{0}",
        subject: message ?? `Selected hunks from ${path}`,
      });
      state.stashes = state.stashes.map((entry, index) => ({ ...entry, index, name: `stash@{${index}}` }));
      if (hunkIndices.length > 0) state.unstaged = state.unstaged.filter((entry) => entry.path !== path);
      return "def5678";
    },
    unstage_paths: () => null,
    discard_file: ({ path }: { path: string }) => { state.unstaged = state.unstaged.filter((x) => x.path !== path); return "backup"; },
    create_commit: () => { state.staged = []; return "def5678"; },
    repository_health: () => ({ branch: "main", commit_count: 1, local_branches: 1, remote_branches: 0, remote_count: 0, tag_count: 0, tracked_files: 1, staged_files: 0, unstaged_files: 1, untracked_files: 0, conflicted_files: 0, shallow: false, object_store_bytes: 1024, scan_incomplete: false, findings: [] }),
    github_check_auth: () => state.githubAuthUser,
    github_list_repos: () => [{
      name: "demo", full_name: "octo/demo", owner: "octo", private: false,
      description: "Mock project", default_branch: "main",
      clone_url: "https://github.com/octo/demo.git", html_url: "https://github.com/octo/demo",
      updated_at: "2026-12-24T10:00:00Z", open_issues_count: 1,
    }],
    github_create_repo: ({ name, description, isPrivate }: { name: string; description: string; isPrivate: boolean }) => ({
      name, full_name: `octo/${name}`, owner: "octo", private: isPrivate, description,
      default_branch: null, clone_url: `https://github.com/octo/${name}.git`,
      html_url: `https://github.com/octo/${name}`, updated_at: "2026-12-24T10:00:00Z", open_issues_count: 0,
    }),
    github_list_prs: () => [{
      number: 8, title: "Example pull request", state: "open",
      html_url: "https://github.com/octo/demo/pull/8", body: null,
      user: { login: "octo", avatar_url: null },
      head: { ref: "feature/test", sha: "abc123" }, base: { ref: "main", sha: "def456" },
      draft: false, merged: false, created_at: "2026-12-20T10:00:00Z",
    }],
    github_create_pr: ({ title, body, head, base, draft }: { title: string; body: string; head: string; base: string; draft: boolean }) => ({
      number: 10, title, state: "open", html_url: "https://github.com/octo/demo/pull/10", body,
      user: { login: "octo", avatar_url: null }, head: { ref: head, sha: "abc123" },
      base: { ref: base, sha: "def456" }, draft, merged: false, created_at: "2026-12-24T10:00:00Z",
    }),
    github_merge_pr: ({ prNumber, mergeMethod }: { prNumber: number; mergeMethod: string }) => ({
      sha: "def5678", merged: true, message: `Pull request ${prNumber} merged using ${mergeMethod}`,
    }),
    github_list_branches: () => [{ name: "main", sha: "abc123", protected: true }],
    github_list_issues: () => [{
      number: 7, title: "Example issue", state: "open",
      html_url: "https://github.com/octo/demo/issues/7", body: null,
      user: { login: "octo", avatar_url: null }, labels: [{ name: "bug", color: "d73a4a" }],
      created_at: "2026-12-20T10:00:00Z",
    }],
    github_oauth_create_issue: ({ title }: { title: string }) => ({
      number: 11,
      title,
      state: "open",
      html_url: "https://github.com/octo/demo/issues/11",
    }),
    github_list_workflow_runs: () => [{
      id: 1, name: "CI", display_title: "CI workflow", head_branch: "main",
      event: "push", status: "completed", conclusion: "success",
      html_url: "https://github.com/octo/demo/actions/runs/1",
      created_at: "2026-12-24T09:00:00Z", updated_at: "2026-12-24T09:05:00Z", run_number: 1,
    }],
    github_logout: () => { state.githubAuthUser = null; return null; },
    github_start_device_flow: () => ({
      device_code: "abcdefghijklmnopqrstuvwxyz1234567890",
      user_code: "ABCD-EFGH", verification_uri: "https://github.com/login/device", expires_in: 900, interval: 5,
    }),
    github_poll_token: async () => {
      // Keep the one-time code visible long enough for the browser journey to assert it.
      await new Promise((resolve) => setTimeout(resolve, 250));
      state.githubAuthUser = { login: "octo", id: 1, name: "Octo User", avatar_url: null };
      return state.githubAuthUser;
    },
    github_clone_repo: () => "/mock/cloned-demo",
    github_owners: () => ({ user: { login: "octo", id: 1, name: null, avatar_url: null }, owners: [{ login: "octo", kind: "user" }] }),
    github_create_repository: ({ name }: { name: string }) => ({ full_name: `octo/${name}`, html_url: "", clone_url: "", ssh_url: "", default_branch: "main", private: true }),
    github_migration_plan: () => ({ target_url: "https://github.com/octo/demo.git", remote_name: "origin", previous_origin_url: null, remote_ref_count: 0, blockers: [], refs: [{ name: "refs/heads/main", local_oid: "abc1234", remote_oid: null, action: { action: "create" } }] }),
    github_migrate: () => { throw { kind: "unknown", message: "dry run must not migrate", details: null, suggested_actions: [], recoverable: true }; },
    "plugin:dialog|open": () => state.repo,
    "plugin:event|listen": () => 1,
    "plugin:event|unlisten": () => null,
    "plugin:shell|open": () => null,
  };
  const w = window as unknown as Record<string, unknown>;
  w.__RAMA_MOCK__ = state;
  w.__TAURI_INTERNALS__ = {
    invoke: async (cmd: string, args?: any) => {
      state.calls.push({ cmd, args });
      const handler = answers[cmd];
      if (!handler) {
        state.unhandled.push(cmd);
        return null;
      }
      return handler(args ?? {});
    },
    transformCallback: (cb: (...a: unknown[]) => void) => {
      const id = Math.floor(Math.random() * 1e9);
      (w as Record<string, unknown>)[`_${id}`] = cb;
      return id;
    },
    metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
  };
}
