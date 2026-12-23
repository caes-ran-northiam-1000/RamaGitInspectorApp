import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { repoKey } from "../../hooks/useRepository";
import { stashApplyPaths, stashFiles } from "../../services/git-api/advanced";
import { useSelectionStore } from "../../stores/selectionStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { useCommand } from "../../hooks/useCommand";
import { usePanelResize } from "../../hooks/usePanelResize";
import { useBranches, useStashes, useTags, useRemotes, useWorktrees } from "../../hooks/useRepository";
import * as refs from "../../services/git-api/refs";
import { EmptyState } from "../common/EmptyState";
import { baseName } from "../../utils/format";
import { FileExplorer } from "../panels/FileExplorer";
import { StatusBar } from "./StatusBar";

export function Sidebar() {
  const repo = useSelectionStore((s) => s.repoPath);
  const sidebarOpen = useLayoutStore((s) => s.sidebarOpen);
  const sidebarWidth = useLayoutStore((s) => s.sidebarWidth);
  const branches = useBranches(repo);
  const tags = useTags(repo);
  const stashes = useStashes(repo);
  const remotes = useRemotes(repo);
  const worktrees = useWorktrees(repo);
  const confirm = useDestructiveAction();
  const run = useCommand();
  const [newBranch, setNewBranch] = useState("");
  const { handleMouseDown } = usePanelResize("sidebar");

  if (!repo) return <aside className={`sidebar ${sidebarOpen ? "open" : ""}`} style={{ width: sidebarWidth }} />;
  const local = branches.data?.filter((b) => !b.is_remote) ?? [];
  const remote = branches.data?.filter((b) => b.is_remote) ?? [];

  return (
    <aside 
      className={`sidebar ${sidebarOpen ? "open" : ""}`} 
      aria-label="Repository navigation"
      style={{ width: sidebarWidth }}
    >
      <div className="sidebar-header">
        <h2 className="sidebar-title">Repository</h2>
        <button 
          className="sidebar-close" 
          onClick={() => useLayoutStore.getState().toggleSidebar()} 
          aria-label="Close sidebar"
        >
          ✕
        </button>
      </div>
      <div className="sidebar-resize-handle" onMouseDown={handleMouseDown} aria-label="Resize sidebar" />
      <div className="sidebar-content">
        <div className="sidebar-section">
          <FileExplorer />
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <h3 className="sidebar-section-title">Create Branch</h3>
          </div>
          <form
            className="sidebar-branch-form"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newBranch.trim();
              if (!name) return;
              void run(() => refs.createBranch(repo, name, null, true)).then((ok) => ok !== undefined && setNewBranch(""));
            }}
          >
            <div className="sidebar-form-row">
              <input 
                aria-label="New branch name" 
                placeholder="Branch name" 
                value={newBranch} 
                onChange={(e) => setNewBranch(e.target.value)} 
              />
              <button 
                type="submit" 
                disabled={!newBranch.trim()}
                className="primary"
              >
                Create
              </button>
            </div>
          </form>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <h3 className="sidebar-section-title">Local Branches</h3>
            <span className="sidebar-section-count">{local.length}</span>
          </div>
          {local.length === 0 && <EmptyState>No branches yet.</EmptyState>}
          <ul className="sidebar-list">
            {local.map((b) => (
              <li key={b.full_name} className={`sidebar-list-item ${b.is_current ? 'current' : ''}`}>
                <div className="sidebar-list-item-main">
                  <span className="sidebar-list-item-name" title={b.subject}>
                    {b.is_current && <span className="current-indicator">●</span>}
                    {b.name}
                  </span>
                  <div className="sidebar-list-item-badges">
                    {b.gone && <span className="badge warn">gone</span>}
                    {(b.ahead > 0 || b.behind > 0) && (
                      <span className="badge">
                        {b.ahead > 0 && `↑${b.ahead}`}
                        {b.behind > 0 && ` ↓${b.behind}`}
                      </span>
                    )}
                  </div>
                </div>
                {!b.is_current && (
                  <div className="sidebar-list-item-actions">
                    <button
                      onClick={() => void run(() => refs.checkoutBranch(repo, b.name, false))}
                    >
                      Switch
                    </button>
                    <button
                      className="danger"
                      aria-label={`Delete ${b.name}`}
                      onClick={() =>
                        confirm({
                          title: `Delete branch ${b.name}?`,
                          description: "A backup of the branch is kept under refs/inspector/backups, so it can be restored from Recovery.",
                          confirmLabel: "Delete branch",
                          onConfirm: async () => {
                            await run(() => refs.deleteBranch(repo, b.name, false));
                          },
                        })
                      }
                    >
                      Delete
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>

        {remote.length > 0 && (
          <div className="sidebar-section">
            <div className="sidebar-section-header">
              <h3 className="sidebar-section-title">Remote Branches</h3>
              <span className="sidebar-section-count">{remote.length}</span>
            </div>
            <ul className="sidebar-list">
              {remote.map((b) => (
                <li key={b.full_name} className="sidebar-list-item">
                  <div className="sidebar-list-item-main">
                    <span className="sidebar-list-item-name">{b.name}</span>
                  </div>
                  <div className="sidebar-list-item-actions">
                    <button
                      onClick={() => void run(() => refs.checkoutBranch(repo, b.name, true))}
                    >
                      Check out
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <h3 className="sidebar-section-title">Tags</h3>
            <span className="sidebar-section-count">{tags.data?.length ?? 0}</span>
          </div>
          {tags.data?.length === 0 && <EmptyState>No tags.</EmptyState>}
          <ul className="sidebar-list">
            {tags.data?.map((t) => (
              <li key={t.name} className="sidebar-list-item">
                <div className="sidebar-list-item-main">
                  <span className="sidebar-list-item-name" title={t.subject}>{t.name}</span>
                  {t.annotated && <span className="badge">annotated</span>}
                </div>
                <div className="sidebar-list-item-actions">
                  <button
                    className="danger"
                    aria-label={`Delete tag ${t.name}`}
                    onClick={() =>
                      confirm({
                        title: `Delete tag ${t.name}?`,
                        description: "The tag is backed up before it is removed. Remote copies are not affected.",
                        confirmLabel: "Delete tag",
                        onConfirm: async () => {
                          await run(() => refs.deleteTag(repo, t.name));
                        },
                      })
                    }
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <h3 className="sidebar-section-title">Stashes</h3>
            <span className="sidebar-section-count">{stashes.data?.length ?? 0}</span>
          </div>
          {stashes.data?.length === 0 && <EmptyState>No stashes.</EmptyState>}
          <ul className="sidebar-list">
            {stashes.data?.map((s) => (
              <StashRow key={s.index} repo={repo!} index={s.index} label={s.subject || s.name} />
            ))}
          </ul>
        </div>

        <div className="sidebar-section">
          <div className="sidebar-section-header">
            <h3 className="sidebar-section-title">Remotes</h3>
            <span className="sidebar-section-count">{remotes.data?.length ?? 0}</span>
          </div>
          {remotes.data?.length === 0 && <EmptyState>No remotes. Add one, or migrate to GitHub.</EmptyState>}
          <ul className="sidebar-list">
            {remotes.data?.map((r) => (
              <li key={r.name} className="sidebar-list-item" title={r.fetch_url}>
                <div className="sidebar-list-item-main">
                  <span className="sidebar-list-item-name">{r.name}</span>
                  <span className="muted mono sidebar-list-item-subtitle">{baseName(r.fetch_url)}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {worktrees.data && worktrees.data.length > 1 && (
          <div className="sidebar-section">
            <div className="sidebar-section-header">
              <h3 className="sidebar-section-title">Worktrees</h3>
              <span className="sidebar-section-count">{worktrees.data.length}</span>
            </div>
            <ul className="sidebar-list">
              {worktrees.data.map((w) => (
                <li key={w.path} className="sidebar-list-item" title={w.path}>
                  <div className="sidebar-list-item-main">
                    <span className="sidebar-list-item-name">{w.branch ?? (w.detached ? "detached" : "bare")}</span>
                    <span className="muted sidebar-list-item-subtitle">{baseName(w.path)}</span>
                  </div>
                  {w.locked && <span className="badge">locked</span>}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <div className="sidebar-status">
        <StatusBar />
      </div>
    </aside>
  );
}

/** One stash: whole-stash actions, plus a picker that restores only chosen files and keeps the stash. */
function StashRow({ repo, index, label }: { repo: string; index: number; label: string }) {
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const files = useQuery({
    queryKey: repoKey(repo, "stash-files", String(index)),
    queryFn: () => stashFiles(repo, index),
    enabled: open,
  });

  const toggle = (path: string) =>
    setPicked((prev) => (prev.includes(path) ? prev.filter((p) => p !== path) : [...prev, path]));

  return (
    <li className="sidebar-stash-item">
      <div className="sidebar-stash-header">
        <span className="sidebar-stash-label" title={label}>{label}</span>
        <div className="sidebar-stash-actions">
          <button 
            className={open ? "active" : ""}
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Hide" : "Files…"}
          </button>
          <button onClick={() => void run(() => refs.applyStash(repo, index, false))}>Apply</button>
          <button onClick={() => void run(() => refs.applyStash(repo, index, true))}>Pop</button>
          <button
            className="danger"
            onClick={() =>
              confirm({
                title: "Drop this stash?",
                description: "The stash commit is backed up first, so it can be restored from Recovery.",
                confirmLabel: "Drop stash",
                onConfirm: async () => {
                  await run(() => refs.dropStash(repo, index));
                },
              })
            }
          >
            Drop
          </button>
        </div>
      </div>
      {open && (
        <div className="sidebar-stash-files">
          {files.isLoading && <p className="muted">Reading files…</p>}
          {files.data?.length === 0 && <p className="muted">This stash changes no files.</p>}
          {files.data?.map((path) => (
            <label key={path} className="sidebar-stash-file">
              <input 
                type="checkbox" 
                checked={picked.includes(path)} 
                onChange={() => toggle(path)} 
              />
              <span className="mono">{path}</span>
            </label>
          ))}
          {files.data && files.data.length > 0 && (
            <button
              className="primary"
              disabled={picked.length === 0}
              onClick={() =>
                void run(() => stashApplyPaths(repo, index, picked)).then((ok) => {
                  if (ok !== undefined) setPicked([]);
                })
              }
            >
              Restore {picked.length || ""} selected file{picked.length === 1 ? "" : "s"}
            </button>
          )}
          <p className="muted sidebar-stash-note">The stash is kept, so you can restore more files later.</p>
        </div>
      )}
    </li>
  );
}
