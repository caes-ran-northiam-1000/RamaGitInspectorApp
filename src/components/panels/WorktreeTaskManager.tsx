
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { repoKey } from "../../hooks/useRepository";
import * as advanced from "../../services/git-api/advanced";
import { activateRepository } from "../../services/repoActions";
import { EmptyState } from "../common/EmptyState";

export function WorktreeTaskManager({ repo }: { repo: string }) {
  const run = useCommand();
  const confirm = useDestructiveAction();
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [branch, setBranch] = useState("");
  const [path, setPath] = useState("");
  const [issueUrl, setIssueUrl] = useState("");
  const tasks = useQuery({ queryKey: repoKey(repo, "worktree-tasks"), queryFn: () => advanced.worktreeTasksList(repo) });
  const refresh = () => client.invalidateQueries({ queryKey: repoKey(repo, "worktree-tasks") });
  const create = async (event: FormEvent) => {
    event.preventDefault();
    const result = await run(() => advanced.worktreeTaskCreate(repo, title.trim(), branch.trim(), path.trim(), issueUrl.trim() || null));
    if (result) {
      setTitle(""); setBranch(""); setPath(""); setIssueUrl("");
      await refresh();
    }
  };
  const updateStatus = async (id: string, status: "active" | "review" | "done") => {
    await run(() => advanced.worktreeTaskSetStatus(repo, id, status));
    await refresh();
  };
  const remove = (task: NonNullable<typeof tasks.data>[number]) => confirm({
    title: `Remove task “${task.title}” and its worktree?`,
    description: "Git will refuse to remove a worktree that contains uncommitted changes. The branch is retained after successful worktree removal.",
    confirmLabel: "Remove worktree",
    onConfirm: async () => { await run(() => advanced.worktreeTaskRemove(repo, task.id)); await refresh(); },
  });
  return (
    <div className="management-section-content worktree-task-manager">
      <div className="management-section-header"><div><h3>Worktree Task Orchestrator</h3><p className="muted">Give each development task its own branch and linked working directory.</p></div><button onClick={() => void tasks.refetch()}>Refresh</button></div>
      <div className="management-card">
        <h4>Create a task workspace</h4>
        <form className="management-compact-form" onSubmit={(event) => void create(event)}>
          <div className="form-row">
            <label className="form-field"><span>Task title</span><input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} required placeholder="Implement profile settings" /></label>
            <label className="form-field"><span>New branch</span><input value={branch} onChange={(e) => setBranch(e.target.value)} required placeholder="feature/profile-settings" /></label>
          </div>
          <label className="form-field"><span>Worktree destination (absolute path)</span><input value={path} onChange={(e) => setPath(e.target.value)} required placeholder="/Users/me/Projects/project-profile-settings" /></label>
          <label className="form-field"><span>Related GitHub issue (optional)</span><input value={issueUrl} onChange={(e) => setIssueUrl(e.target.value)} placeholder="https://github.com/owner/repo/issues/123" /></label>
          <button className="primary" disabled={!title.trim() || !branch.trim() || !path.trim()}>Create task and worktree</button>
        </form>
      </div>
      <div className="management-card-list">
        {tasks.isLoading && <p className="muted">Loading task workspaces…</p>}
        {tasks.isError && <p className="github-inline-error" role="alert">Could not read the task registry. <button onClick={() => void tasks.refetch()}>Retry</button></p>}
        {tasks.data?.length === 0 && <EmptyState>No task workspaces yet. Create one to start parallel development.</EmptyState>}
        {(tasks.data ?? []).map((task) => (
          <article className="management-card-item worktree-task-item" key={task.id}>
            <div className="management-card-item-main">
              <div className="management-card-item-header"><strong>{task.title}</strong><span className={task.status === "done" ? "badge ok" : task.status === "review" ? "badge warn" : "badge"}>{task.status}</span></div>
              <span className="mono muted management-card-item-subtitle">{task.branch}</span>
              <span className="mono muted management-card-item-subtitle">{task.worktree_path}</span>
              {task.issue_url && <a href={task.issue_url} target="_blank" rel="noreferrer">Related issue</a>}
            </div>
            <div className="management-card-item-actions">
              <select aria-label={`Status for ${task.title}`} value={task.status} onChange={(e) => void updateStatus(task.id, e.target.value as "active" | "review" | "done")}>
                <option value="active">Active</option><option value="review">In review</option><option value="done">Done</option>
              </select>
              <button onClick={() => void activateRepository(task.worktree_path)}>Open</button>
              <button className="danger" onClick={() => remove(task)}>Remove</button>
            </div>
          </article>
        ))}
      </div>
      <p className="muted small">Tasks are stored in the shared Git common directory, so they remain visible from the primary repository and linked worktrees.</p>
    </div>
  );
}
