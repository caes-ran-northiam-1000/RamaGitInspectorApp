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
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<"low" | "normal" | "high" | "urgent">("normal");
  const [branch, setBranch] = useState("");
  const [path, setPath] = useState("");
  const [issueUrl, setIssueUrl] = useState("");
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});
  const tasks = useQuery({ queryKey: repoKey(repo, "worktree-tasks"), queryFn: () => advanced.worktreeTasksList(repo) });
  const refresh = () => client.invalidateQueries({ queryKey: repoKey(repo, "worktree-tasks") });

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const result = await run(async () => {
      const task = await advanced.worktreeTaskCreate(repo, title.trim(), branch.trim(), path.trim(), issueUrl.trim() || null);
      if (description.trim() || priority !== "normal") {
        return advanced.worktreeTaskUpdateDetails(repo, task.id, description.trim() || null, priority);
      }
      return task;
    });
    if (result) {
      setTitle(""); setDescription(""); setPriority("normal"); setBranch(""); setPath(""); setIssueUrl("");
      await refresh();
    }
  };
  const updateStatus = async (id: string, status: "active" | "review" | "done") => {
    await run(() => advanced.worktreeTaskSetStatus(repo, id, status));
    await refresh();
  };
  const updateDetails = async (task: NonNullable<typeof tasks.data>[number], nextPriority: typeof priority) => {
    await run(() => advanced.worktreeTaskUpdateDetails(repo, task.id, task.description ?? null, nextPriority));
    await refresh();
  };
  const addSubtask = async (id: string) => {
    const draft = (subtaskDrafts[id] ?? "").trim();
    if (!draft) return;
    const result = await run(() => advanced.worktreeTaskAddSubtask(repo, id, draft));
    if (result) { setSubtaskDrafts((current) => ({ ...current, [id]: "" })); await refresh(); }
  };
  const toggleSubtask = async (id: string, subtaskId: string, completed: boolean) => {
    await run(() => advanced.worktreeTaskSetSubtaskCompleted(repo, id, subtaskId, completed));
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
          <label className="form-field"><span>Description / acceptance notes</span><textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={4000} placeholder="Describe the outcome, constraints and acceptance criteria…" /></label>
          <div className="form-row">
            <label className="form-field"><span>Priority</span><select value={priority} onChange={(e) => setPriority(e.target.value as typeof priority)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
            <label className="form-field"><span>Related GitHub issue (optional)</span><input value={issueUrl} onChange={(e) => setIssueUrl(e.target.value)} placeholder="https://github.com/owner/repo/issues/123" /></label>
          </div>
          <label className="form-field"><span>Worktree destination (absolute path)</span><input value={path} onChange={(e) => setPath(e.target.value)} required placeholder="/Users/me/Projects/project-profile-settings" /></label>
          <button className="primary" disabled={!title.trim() || !branch.trim() || !path.trim()}>Create task and worktree</button>
        </form>
      </div>
      <div className="management-card-list">
        {tasks.isLoading && <p className="muted">Loading task workspaces…</p>}
        {tasks.isError && <p className="github-inline-error" role="alert">Could not read the task registry. <button onClick={() => void tasks.refetch()}>Retry</button></p>}
        {tasks.data?.length === 0 && <EmptyState>No task workspaces yet. Create one to start parallel development.</EmptyState>}
        {(tasks.data ?? []).map((task) => {
          // Backward compatibility for task registries created before descriptions,
          // priorities and subtasks were introduced.
          const subtasks = task.subtasks ?? [];
          const priorityValue = task.priority ?? "normal";
          const description = task.description ?? null;
          const completed = subtasks.filter((item) => item.completed).length;
          return (
            <article className="management-card-item worktree-task-item" key={task.id}>
              <div className="management-card-item-main">
                <div className="management-card-item-header"><strong>{task.title}</strong><span className={task.status === "done" ? "badge ok" : task.status === "review" ? "badge warn" : "badge"}>{task.status}</span><span className={priorityValue === "urgent" ? "badge warn" : "badge"}>{priorityValue}</span></div>
                <span className="mono muted management-card-item-subtitle">{task.branch}</span>
                <span className="mono muted management-card-item-subtitle">{task.worktree_path}</span>
                {description && <p className="muted">{description}</p>}
                {task.issue_url && <a href={task.issue_url} target="_blank" rel="noreferrer">Related issue</a>}
                <div className="task-subtasks">
                  <div className="management-card-item-header"><strong>Subtasks</strong><span className="muted small">{completed}/{subtasks.length} complete</span></div>
                  {subtasks.map((subtask) => (
                    <label className="check-field" key={subtask.id}>
                      <input type="checkbox" checked={subtask.completed} onChange={(e) => void toggleSubtask(task.id, subtask.id, e.target.checked)} />
                      <span>{subtask.title}</span>
                    </label>
                  ))}
                  <div className="form-row">
                    <input aria-label={`New subtask for ${task.title}`} value={subtaskDrafts[task.id] ?? ""} onChange={(e) => setSubtaskDrafts((current) => ({ ...current, [task.id]: e.target.value }))} maxLength={160} placeholder="Add a subtask…" />
                    <button disabled={!(subtaskDrafts[task.id] ?? "").trim() || subtasks.length >= 100} onClick={() => void addSubtask(task.id)}>Add</button>
                  </div>
                  <label className="form-field"><span>Priority</span><select value={priorityValue} onChange={(e) => void updateDetails(task, e.target.value as typeof priority)}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
                </div>
              </div>
              <div className="management-card-item-actions">
                <select aria-label={`Status for ${task.title}`} value={task.status} onChange={(e) => void updateStatus(task.id, e.target.value as "active" | "review" | "done")}>
                  <option value="active">Active</option><option value="review">In review</option><option value="done">Done</option>
                </select>
                <button onClick={() => void activateRepository(task.worktree_path)}>Open</button>
                <button className="danger" onClick={() => remove(task)}>Remove</button>
              </div>
            </article>
          );
        })}
      </div>
      <p className="muted small">Task descriptions, priorities and subtasks are stored in the shared Git common-directory registry, so they remain visible from the primary repository and linked worktrees. Existing task registries are migrated transparently when read.</p>
    </div>
  );
}
