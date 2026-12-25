import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { repoKey } from "../../hooks/useRepository";
import * as advanced from "../../services/git-api/advanced";
import { activateRepository } from "../../services/repoActions";
import { EmptyState } from "../common/EmptyState";
import type { WorktreeTask } from "../../types/advanced";

type TaskPriority = "low" | "normal" | "high" | "urgent";
type TaskStatus = "active" | "review" | "done";
type Task = WorktreeTask;

const columns: { status: TaskStatus; title: string }[] = [
  { status: "active", title: "Active" },
  { status: "review", title: "In review" },
  { status: "done", title: "Completed" },
];

export function WorktreeTaskManager({ repo }: { repo: string }) {
  const run = useCommand();
  const confirm = useDestructiveAction();
  const client = useQueryClient();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [priority, setPriority] = useState<TaskPriority>("normal");
  const [branch, setBranch] = useState("");
  const [path, setPath] = useState("");
  const [issueUrl, setIssueUrl] = useState("");
  const [search, setSearch] = useState("");
  const [viewMode, setViewMode] = useState<"list" | "board">("board");
  const [subtaskDrafts, setSubtaskDrafts] = useState<Record<string, string>>({});
  const [descriptionDrafts, setDescriptionDrafts] = useState<Record<string, string>>({});

  const tasks = useQuery({
    queryKey: repoKey(repo, "worktree-tasks"),
    queryFn: () => advanced.worktreeTasksList(repo),
  });
  const refresh = () => client.invalidateQueries({ queryKey: repoKey(repo, "worktree-tasks") });

  const visibleTasks = useMemo(() => {
    const query = search.trim().toLocaleLowerCase();
    const rows = tasks.data ?? [];
    if (!query) return rows;
    return rows.filter((task) =>
      [task.title, task.description ?? "", task.branch, task.worktree_path, task.issue_url ?? ""]
        .some((value) => value.toLocaleLowerCase().includes(query)),
    );
  }, [tasks.data, search]);

  const create = async (event: FormEvent) => {
    event.preventDefault();
    const result = await run(async () => {
      const task = await advanced.worktreeTaskCreate(
        repo, title.trim(), branch.trim(), path.trim(), issueUrl.trim() || null,
      );
      if (description.trim() || priority !== "normal") {
        return advanced.worktreeTaskUpdateDetails(
          repo, task.id, description.trim() || null, priority,
        );
      }
      return task;
    });
    if (result) {
      setTitle("");
      setDescription("");
      setPriority("normal");
      setBranch("");
      setPath("");
      setIssueUrl("");
      await refresh();
    }
  };

  const updateStatus = async (id: string, nextStatus: TaskStatus) => {
    const result = await run(() => advanced.worktreeTaskSetStatus(repo, id, nextStatus));
    if (result) await refresh();
  };

  const updatePriority = async (task: Task, nextPriority: TaskPriority) => {
    const nextDescription = descriptionDrafts[task.id] ?? task.description ?? "";
    const result = await run(() => advanced.worktreeTaskUpdateDetails(
      repo, task.id, nextDescription.trim() || null, nextPriority,
    ));
    if (result) {
      setDescriptionDrafts((current) => {
        const next = { ...current };
        delete next[task.id];
        return next;
      });
      await refresh();
    }
  };

  const saveDescription = async (task: Task) => {
    const nextDescription = (descriptionDrafts[task.id] ?? task.description ?? "").trim();
    const result = await run(() => advanced.worktreeTaskUpdateDetails(
      repo, task.id, nextDescription || null, (task.priority ?? "normal") as TaskPriority,
    ));
    if (result) {
      setDescriptionDrafts((current) => {
        const next = { ...current };
        delete next[task.id];
        return next;
      });
      await refresh();
    }
  };

  const addSubtask = async (id: string) => {
    const draft = (subtaskDrafts[id] ?? "").trim();
    if (!draft) return;
    const result = await run(() => advanced.worktreeTaskAddSubtask(repo, id, draft));
    if (result) {
      setSubtaskDrafts((current) => ({ ...current, [id]: "" }));
      await refresh();
    }
  };

  const toggleSubtask = async (id: string, subtaskId: string, completed: boolean) => {
    const result = await run(() =>
      advanced.worktreeTaskSetSubtaskCompleted(repo, id, subtaskId, completed),
    );
    if (result) await refresh();
  };

  const remove = (task: Task) => confirm({
    title: `Remove task “${task.title}” and its worktree?`,
    description: "Git will refuse to remove a worktree that contains uncommitted changes. The branch is retained after successful worktree removal.",
    confirmLabel: "Remove worktree",
    onConfirm: async () => {
      const result = await run(() => advanced.worktreeTaskRemove(repo, task.id));
      if (result !== undefined) await refresh();
    },
  });

  const renderTask = (task: Task) => {
    const subtasks = task.subtasks ?? [];
    const taskPriority = (task.priority ?? "normal") as TaskPriority;
    const taskDescription = descriptionDrafts[task.id] ?? task.description ?? "";
    const completed = subtasks.filter((item) => item.completed).length;
    const progress = subtasks.length ? Math.round((completed / subtasks.length) * 100) : 0;
    return (
      <article className="management-card-item worktree-task-item" key={task.id}>
        <div className="management-card-item-main">
          <div className="management-card-item-header">
            <strong>{task.title}</strong>
            <span className={task.status === "done" ? "badge ok" : task.status === "review" ? "badge warn" : "badge"}>{task.status}</span>
            <span className={taskPriority === "urgent" ? "badge warn" : "badge"}>{taskPriority}</span>
          </div>
          <span className="mono muted management-card-item-subtitle">{task.branch}</span>
          <span className="mono muted management-card-item-subtitle">{task.worktree_path}</span>
          {task.issue_url && <a href={task.issue_url} target="_blank" rel="noreferrer">Related GitHub issue</a>}

          <details className="task-description-editor">
            <summary>{taskDescription.trim() ? "Edit acceptance notes" : "Add acceptance notes"}</summary>
            <textarea
              rows={3}
              maxLength={4000}
              value={taskDescription}
              onChange={(event) => setDescriptionDrafts((current) => ({
                ...current, [task.id]: event.target.value,
              }))}
              placeholder="Describe the expected outcome, constraints and acceptance criteria…"
            />
            <button
              disabled={taskDescription === (task.description ?? "")}
              onClick={() => void saveDescription(task)}
            >
              Save notes
            </button>
          </details>

          <div className="task-subtasks">
            <div className="management-card-item-header">
              <strong>Subtasks</strong>
              <span className="muted small">{completed}/{subtasks.length} complete</span>
            </div>
            {subtasks.length > 0 && (
              <div className="task-subtask-progress" role="progressbar" aria-label="Subtask completion" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}>
                <span style={{ width: `${progress}%` }} />
              </div>
            )}
            {subtasks.map((subtask) => (
              <label className="check-field" key={subtask.id}>
                <input
                  type="checkbox"
                  checked={subtask.completed}
                  onChange={(event) => void toggleSubtask(task.id, subtask.id, event.target.checked)}
                />
                <span>{subtask.title}</span>
              </label>
            ))}
            <div className="form-row">
              <input
                aria-label={`New subtask for ${task.title}`}
                value={subtaskDrafts[task.id] ?? ""}
                onChange={(event) => setSubtaskDrafts((current) => ({
                  ...current, [task.id]: event.target.value,
                }))}
                maxLength={160}
                placeholder="Add a subtask…"
              />
              <button
                disabled={!(subtaskDrafts[task.id] ?? "").trim() || subtasks.length >= 100}
                onClick={() => void addSubtask(task.id)}
              >
                Add
              </button>
            </div>
          </div>
        </div>
        <div className="management-card-item-actions">
          <select
            aria-label={`Priority for ${task.title}`}
            value={taskPriority}
            onChange={(event) => void updatePriority(task, event.target.value as TaskPriority)}
          >
            <option value="low">Low</option>
            <option value="normal">Normal</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>
          <select
            aria-label={`Status for ${task.title}`}
            value={task.status as TaskStatus}
            onChange={(event) => void updateStatus(task.id, event.target.value as TaskStatus)}
          >
            <option value="active">Active</option>
            <option value="review">In review</option>
            <option value="done">Completed</option>
          </select>
          <button onClick={() => void activateRepository(task.worktree_path)}>Open worktree</button>
          <button className="danger" onClick={() => remove(task)}>Remove</button>
        </div>
      </article>
    );
  };

  return (
    <div className="management-section-content worktree-task-manager">
      <div className="management-section-header">
        <div>
          <h3>Worktree Task Orchestrator</h3>
          <p className="muted">Plan work, track acceptance criteria and give each task its own Git branch and working directory.</p>
        </div>
        <button onClick={() => void tasks.refetch()}>Refresh</button>
      </div>

      <div className="management-card">
        <h4>Create a task workspace</h4>
        <form className="management-compact-form" onSubmit={(event) => void create(event)}>
          <div className="form-row">
            <label className="form-field">
              <span>Task title</span>
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} required placeholder="Implement profile settings" />
            </label>
            <label className="form-field">
              <span>New branch</span>
              <input value={branch} onChange={(event) => setBranch(event.target.value)} required placeholder="feature/profile-settings" />
            </label>
          </div>
          <label className="form-field">
            <span>Description / acceptance notes</span>
            <textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} maxLength={4000} placeholder="Describe the outcome, constraints and acceptance criteria…" />
          </label>
          <div className="form-row">
            <label className="form-field">
              <span>Priority</span>
              <select value={priority} onChange={(event) => setPriority(event.target.value as TaskPriority)}>
                <option value="low">Low</option><option value="normal">Normal</option>
                <option value="high">High</option><option value="urgent">Urgent</option>
              </select>
            </label>
            <label className="form-field">
              <span>Related GitHub issue (optional)</span>
              <input value={issueUrl} onChange={(event) => setIssueUrl(event.target.value)} placeholder="https://github.com/owner/repo/issues/123" />
            </label>
          </div>
          <label className="form-field">
            <span>Worktree destination (absolute path)</span>
            <input value={path} onChange={(event) => setPath(event.target.value)} required placeholder="/Users/me/Projects/project-profile-settings" />
          </label>
          <button className="primary" disabled={!title.trim() || !branch.trim() || !path.trim()}>
            Create task and worktree
          </button>
        </form>
      </div>

      <div className="task-board-toolbar">
        <label className="form-field task-board-search">
          <span>Find a task</span>
          <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, branch, notes or issue URL…" />
        </label>
        <div className="task-view-switch" role="group" aria-label="Task layout">
          <button className={viewMode === "board" ? "active" : ""} aria-pressed={viewMode === "board"} onClick={() => setViewMode("board")}>Board</button>
          <button className={viewMode === "list" ? "active" : ""} aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}>List</button>
        </div>
      </div>

      {tasks.isLoading && <p className="muted">Loading task workspaces…</p>}
      {tasks.isError && <p className="github-inline-error" role="alert">Could not read the task registry. <button onClick={() => void tasks.refetch()}>Retry</button></p>}
      {!tasks.isLoading && !tasks.isError && visibleTasks.length === 0 && (
        <EmptyState>
          {tasks.data?.length ? "No tasks match this search." : "No task workspaces yet. Create one to start parallel development."}
        </EmptyState>
      )}

      {viewMode === "board" ? (
        <div className="task-board-grid">
          {columns.map((column) => {
            const rows = visibleTasks.filter((task) => task.status === column.status);
            return (
              <section className="task-board-column" key={column.status}>
                <header>
                  <strong>{column.title}</strong>
                  <span className="badge">{rows.length}</span>
                </header>
                <div className="task-board-column-content">
                  {rows.map(renderTask)}
                  {rows.length === 0 && <p className="muted small task-board-empty">Nothing here.</p>}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="management-card-list">
          {visibleTasks.map(renderTask)}
        </div>
      )}

      <p className="muted small">Task notes, priorities and subtasks live in the shared Git common-directory registry, so linked worktrees see the same plan. Older task records are upgraded when read.</p>
    </div>
  );
}
