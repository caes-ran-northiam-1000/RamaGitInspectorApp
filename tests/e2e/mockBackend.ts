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
    reviewThreadResolved: false,
    issueState: "open" as "open" | "closed",
    bisect: { active: false, current_commit: null as string | null, log: "", bad_commit_anchor: null as string | null },
    tasks: [] as {
      id: string; title: string; description: string | null;
      priority: "low" | "normal" | "high" | "urgent";
      subtasks: { id: string; title: string; completed: boolean; created_at: number }[];
      attachments: { id: string; name: string; size_bytes: number; relative_path: string; created_at: number }[];
      branch: string; worktree_path: string; issue_url: string | null;
      status: "active" | "review" | "done"; created_at: number; updated_at: number;
    }[],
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
    stash_hunks: ({ path, hunkIndices, message }: {
      path: string; hunkIndices: number[]; message: string | null;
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
    conflicts_list: () => ["src/app.ts"],
    conflict_sides: () => ({
      base: "const count = 1;\n",
      ours: "const count = 2;\n",
      theirs: "const count = 3;\n",
      is_binary: false,
      has_markers: true,
    }),
    conflict_take_side: () => null,
    conflict_save_resolution: () => null,
    conflict_mark_resolved: () => null,
    create_commit: () => { state.staged = []; return "def5678"; },
    repository_health: () => ({ branch: "main", commit_count: 1, local_branches: 1, remote_branches: 0, remote_count: 0, tag_count: 0, tracked_files: 1, staged_files: 0, unstaged_files: 1, untracked_files: 0, conflicted_files: 0, shallow: false, object_store_bytes: 1024, scan_incomplete: false, findings: [] }),
    repository_quality: () => ({
      score: 87, manifest_count: 2, lockfile_count: 2, workflow_count: 1,
      findings: [{
        severity: "warning", code: "workflow-write-all",
        title: "Workflow grants broad write permissions",
        path: ".github/workflows/ci.yml",
        detail: "A workflow declares permissions: write-all.",
        recommendation: "Grant only the permissions required by each job.",
      }],
    }),
    bisect_status: () => state.bisect,
    bisect_start: ({ bad, good }: { bad: string; good: string }) => {
      state.bisect = {
        active: true, current_commit: bad,
        log: `git bisect start ${bad} ${good}`,
        bad_commit_anchor: bad,
      };
      return null;
    },
    bisect_mark: ({ result }: { result: "good" | "bad" | "skip" }) => {
      state.bisect = { ...state.bisect, log: state.bisect.log + `\ngit bisect ${result}` };
      return null;
    },
    bisect_reset: () => {
      state.bisect = { active: false, current_commit: null, log: "", bad_commit_anchor: null };
      return null;
    },
    worktree_tasks_list: () => state.tasks,
    worktree_task_create: ({ title, branch, worktreePath, issueUrl, description, priority }: {
      title: string; branch: string; worktreePath: string; issueUrl: string | null;
      description: string | null; priority: "low" | "normal" | "high" | "urgent";
    }) => {
      const timestamp = Date.now();
      const task = {
        id: `task-${timestamp}`, title, description,
        priority, subtasks: [], attachments: [],
        branch, worktree_path: worktreePath,
        issue_url: issueUrl, status: "active" as const,
        created_at: timestamp, updated_at: timestamp,
      };
      state.tasks.push(task);
      return task;
    },
    worktree_task_update_details: ({ id, description, priority }: {
      id: string; description: string | null; priority: "low" | "normal" | "high" | "urgent";
    }) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      task.description = description;
      task.priority = priority;
      task.updated_at = Date.now();
      return task;
    },
    worktree_task_add_subtask: ({ id, title }: { id: string; title: string }) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      task.subtasks.push({ id: `subtask-${Date.now()}`, title, completed: false, created_at: Date.now() });
      task.updated_at = Date.now();
      return task;
    },
    worktree_task_set_subtask_completed: ({ id, subtaskId, completed }: {
      id: string; subtaskId: string; completed: boolean;
    }) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      const subtask = task.subtasks.find((item) => item.id === subtaskId);
      if (!subtask) return null;
      subtask.completed = completed;
      task.updated_at = Date.now();
      return task;
    },
    worktree_task_set_status: ({ id, status }: { id: string; status: "active" | "review" | "done" }) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      task.status = status;
      task.updated_at = Date.now();
      return task;
    },
    worktree_task_set_issue_url: ({ id, issueUrl }: { id: string; issueUrl: string | null }) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      task.issue_url = issueUrl;
      task.updated_at = Date.now();
      return task;
    },
    worktree_task_add_attachment: ({ id, sourcePath }: { id: string; sourcePath: string }) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      task.attachments.push({
        id: `attachment-${Date.now()}`,
        name: sourcePath.split("/").pop() ?? "attachment",
        size_bytes: 2048,
        relative_path: `${id}/attachment-design.png`,
        created_at: Date.now(),
      });
      task.updated_at = Date.now();
      return task;
    },
    worktree_task_remove_attachment: ({ id, attachmentId }: { id: string; attachmentId: string }) => {
      const task = state.tasks.find((item) => item.id === id);
      if (!task) return null;
      task.attachments = task.attachments.filter((item) => item.id !== attachmentId);
      return task;
    },
    worktree_task_attachment_path: ({ id, attachmentId }: { id: string; attachmentId: string }) => {
      const task = state.tasks.find((item) => item.id === id);
      return task?.attachments.some((item) => item.id === attachmentId)
        ? `/mock/task-attachments/${id}/design.png`
        : null;
    },
    worktree_task_remove: ({ id }: { id: string }) => {
      state.tasks = state.tasks.filter((task) => task.id !== id);
      return null;
    },
    github_check_auth: () => state.githubAuthUser,
    github_repository_access: ({ owner, repo }: { owner: string; repo: string }) => ({
      full_name: `${owner}/${repo}`,
      default_branch: "main",
      archived: false,
      permissions: { admin: true, maintain: true, push: true, triage: true, pull: true },
    }),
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
      html_url: "https://github.com/octo/demo/pull/8", body: "A focused test change.",
      user: { login: "octo", avatar_url: null },
      head: { ref: "feature/test", sha: "abc123" }, base: { ref: "main", sha: "def456" },
      draft: false, merged: false, created_at: "2026-12-20T10:00:00Z",
    }],
    github_pr_files: () => [{
      filename: "src/app.ts", status: "modified", additions: 2, deletions: 1, changes: 3,
      patch: "@@ -1,1 +1,2 @@\n-const count = 1;\n+const count = 2;\n+export { count };",
    }],
    github_pr_reviews: () => [{
      id: 44, user: { login: "reviewer", avatar_url: null }, state: "COMMENTED",
      body: "Please add a small regression test.", submitted_at: "2026-12-24T10:00:00Z",
      html_url: "https://github.com/octo/demo/pull/8#pullrequestreview-44",
    }],
    github_pr_review_comments: () => [{
      id: 45, in_reply_to_id: null, user: { login: "reviewer", avatar_url: null }, path: "src/app.ts",
      line: 2, original_line: 2, body: "Could we cover the zero value too?",
      created_at: "2026-12-24T10:05:00Z",
      html_url: "https://github.com/octo/demo/pull/8#discussion_r45",
    }],
    github_pr_review_threads: () => [{
      id: "PRRT_kwDOExampleThread",
      is_resolved: state.reviewThreadResolved,
      is_outdated: false,
      path: "src/app.ts",
      line: 2,
      start_line: null,
      comments: [{
        id: "PRRC_kwDOExampleComment",
        database_id: 45,
        body: "Resolve this thread after verifying the regression test.",
        created_at: "2026-12-24T10:05:00Z",
        url: "https://github.com/octo/demo/pull/8#discussion_r45",
        author_login: "reviewer",
      }],
    }],
    github_set_pr_review_thread_resolved: ({ threadId, resolved }: { threadId: string; resolved: boolean }) => {
      state.reviewThreadResolved = resolved;
      return { thread_id: threadId, is_resolved: resolved };
    },
    github_reply_pr_comment: ({ prNumber, commentId, body }: {
      prNumber: number; commentId: number; body: string;
    }) => ({
      id: 46, in_reply_to_id: commentId, user: { login: "octo", avatar_url: null },
      path: "src/app.ts", line: 2, original_line: 2, body,
      created_at: new Date().toISOString(),
      html_url: `https://github.com/octo/demo/pull/${prNumber}#discussion_r46`,
    }),
    github_submit_pr_review: ({ prNumber, event, body, comments }: {
      prNumber: number; event: string; body: string; comments: unknown[];
    }) => ({
      id: 100, user: { login: "octo", avatar_url: null },
      state: event === "APPROVE" ? "APPROVED" : event === "REQUEST_CHANGES" ? "CHANGES_REQUESTED" : "COMMENTED",
      body, submitted_at: "2026-12-24T10:10:00Z",
      html_url: `https://github.com/octo/demo/pull/${prNumber}#pullrequestreview-100`,
      comments,
    }),
    github_request_pr_reviewers: () => null,
    github_create_pr: ({ title, body, head, base, draft }: { title: string; body: string; head: string; base: string; draft: boolean }) => ({
      number: 10, title, state: "open", html_url: "https://github.com/octo/demo/pull/10", body,
      user: { login: "octo", avatar_url: null }, head: { ref: head, sha: "abc123" },
      base: { ref: base, sha: "def456" }, draft, merged: false, created_at: "2026-12-24T10:00:00Z",
    }),
    github_merge_pr: ({ prNumber, mergeMethod }: { prNumber: number; mergeMethod: string }) => ({
      sha: "def5678", merged: true, message: `Pull request ${prNumber} merged using ${mergeMethod}`,
    }),
    github_list_branches: () => [{ name: "main", sha: "abc123", protected: true }],
    github_list_issues: ({ state: requestedState }: { state: "open" | "closed" | "all" }) => (
      requestedState === "all" || requestedState === state.issueState
        ? [{
            number: 7, title: "Example issue", state: state.issueState,
            html_url: "https://github.com/octo/demo/issues/7", body: null,
            user: { login: "octo", avatar_url: null }, labels: [{ name: "bug", color: "d73a4a" }],
            created_at: "2026-12-20T10:00:00Z",
          }]
        : []
    ),
    github_set_issue_state: ({ issueNumber, state: nextState }: { issueNumber: number; state: "open" | "closed" }) => {
      state.issueState = nextState;
      return {
        number: issueNumber, title: "Example issue", state: nextState,
        html_url: "https://github.com/octo/demo/issues/7", body: null,
        user: { login: "octo", avatar_url: null }, labels: [{ name: "bug", color: "d73a4a" }],
        created_at: "2026-12-20T10:00:00Z",
      };
    },
    github_post_issue_comment: ({ owner, repo, issueNumber, body }: {
      owner: string; repo: string; issueNumber: number; body: string;
    }) => ({
      id: 99, body,
      html_url: `https://github.com/${owner}/${repo}/issues/${issueNumber}#issuecomment-99`,
      created_at: "2026-12-25T10:00:00Z",
    }),
    github_oauth_create_issue: ({ title }: { title: string }) => ({
      number: 11,
      title,
      state: "open",
      html_url: "https://github.com/octo/demo/issues/11",
    }),
    github_list_workflows: () => [{
      id: 10, name: "CI workflow", path: ".github/workflows/ci.yml", state: "active",
      html_url: "https://github.com/octo/demo/actions/workflows/ci.yml",
    }],
    github_list_workflow_artifacts: () => [{
      id: 101, name: "test-results", size_in_bytes: 2048, expired: false,
      created_at: "2026-12-24T09:05:00Z", expires_at: "2027-01-24T09:05:00Z",
    }],
    github_download_workflow_artifact: ({ destinationPath }: { destinationPath: string }) => destinationPath,
    github_inspect_workflow_artifact_archive: ({ archivePath }: { archivePath: string }) => ({
      archive_path: archivePath,
      archive_size_bytes: 2048,
      entry_count: 2,
      total_uncompressed_bytes: 4096,
      has_encrypted_entries: false,
      has_unsafe_paths: false,
      has_symlinks: false,
      entries: [
        {
          name: "results/summary.json", compressed_size_bytes: 1024, size_bytes: 2048,
          compression_method: 8, is_directory: false, is_symlink: false,
          encrypted: false, unsafe_path: false, suspicious_compression: false,
        },
        {
          name: "results/", compressed_size_bytes: 0, size_bytes: 0,
          compression_method: 0, is_directory: true, is_symlink: false,
          encrypted: false, unsafe_path: false, suspicious_compression: false,
        },
      ],
    }),
    github_get_workflow_job_logs: () => ({
      content: "Checkout complete\\nTests passed\\n",
      truncated: false,
    }),
    github_list_workflow_jobs: () => [{
      id: 20, name: "Build application", status: "completed", conclusion: "success",
      started_at: "2026-12-24T09:00:00Z", completed_at: "2026-12-24T09:04:00Z",
      html_url: "https://github.com/octo/demo/actions/runs/1/job/20",
      steps: [
        { name: "Checkout", status: "completed", conclusion: "success", number: 1, started_at: null, completed_at: null },
        { name: "Run tests", status: "completed", conclusion: "success", number: 2, started_at: null, completed_at: null },
      ],
    }],
    github_dispatch_workflow: () => null,
    github_rerun_workflow: () => null,
    github_cancel_workflow: () => null,
    github_list_workflow_runs: () => [
      {
        id: 1, name: "CI", display_title: "CI workflow", head_branch: "main",
        event: "push", status: "completed", conclusion: "failure",
        html_url: "https://github.com/octo/demo/actions/runs/1",
        created_at: "2026-12-24T09:00:00Z", updated_at: "2026-12-24T09:05:00Z", run_number: 1,
      },
      {
        id: 2, name: "Release", display_title: "Release workflow", head_branch: "main",
        event: "workflow_dispatch", status: "in_progress", conclusion: null,
        html_url: "https://github.com/octo/demo/actions/runs/2",
        created_at: "2026-12-24T09:10:00Z", updated_at: "2026-12-24T09:10:00Z", run_number: 2,
      },
    ],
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
    "plugin:dialog|open": (args: { options?: { multiple?: boolean } } = {}) =>
      args.options?.multiple ? ["/mock/source/design.png"] : state.repo,
    "plugin:dialog|save": () => "/mock/downloads/test-results.zip",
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
