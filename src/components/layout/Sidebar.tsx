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
        <h2 className="section-title">Repository</h2>
        <button className="icon-button" onClick={() => useLayoutStore.getState().toggleSidebar()} aria-label="Close sidebar">✕</button>
      </div>
      <div className="sidebar-resize-handle" onMouseDown={handleMouseDown} aria-label="Resize sidebar" />
      <div className="sidebar-content">
        <div className="sidebar-section">
          <h3 className="sidebar-section-title">Files</h3>
          <FileExplorer />
        </div>

        <div className="sidebar-section">
          <h3 className="sidebar-section-title">Create Branch</h3>
          <form
            className="form"
            onSubmit={(e) => {
              e.preventDefault();
              const name = newBranch.trim();
              if (!name) return;
              void run(() => refs.createBranch(repo, name, null, true)).then((ok) => ok !== undefined && setNewBranch(""));
            }}
          >
            <div className="row">
              <input 
                aria-label="New branch name" 
                placeholder="Branch name" 
                value={newBranch} 
                onChange={(e) => setNewBranch(e.target.value)} 
                style={{ flex: 1, minWidth: 0, padding: "10px 12px", borderRadius: "6px", border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)" }} 
              />
              <button 
                type="submit" 
                disabled={!newBranch.trim()}
                style={{ padding: "10px 16px", borderRadius: "6px", border: "none", background: "var(--accent)", color: "var(--accent-text)", cursor: "pointer", fontWeight: "500" }}
              >
                Create
              </button>
            </div>
          </form>
        </div>

        <div className="sidebar-section">
          <h3 className="sidebar-section-title">Local Branches</h3>
          {local.length === 0 && <EmptyState>No branches yet.</EmptyState>}
          <ul className="list">
            {local.map((b) => (
              <li key={b.full_name} className={b.is_current ? "selected" : undefined} style={{ padding: "10px 12px", borderRadius: "6px", marginBottom: "4px", display: "flex", alignItems: "center", gap: "8px" }}>
                <span className="grow" title={b.subject} style={{ fontSize: "13px" }}>{b.is_current ? "● " : ""}{b.name}</span>
                {b.gone && <span className="badge warn" style={{ fontSize: "11px", padding: "2px 6px" }}>gone</span>}
                {(b.ahead > 0 || b.behind > 0) && <span className="badge" style={{ fontSize: "11px", padding: "2px 6px" }}>↑{b.ahead} ↓{b.behind}</span>}
                {!b.is_current && (
                  <div style={{ display: "flex", gap: "4px" }}>
                    <button
                      className="link"
                      onClick={() => void run(() => refs.checkoutBranch(repo, b.name, false))}
                      style={{ fontSize: "12px", padding: "4px 8px", borderRadius: "4px", border: "1px solid var(--border)", background: "transparent", cursor: "pointer" }}
                    >
                      Switch
                    </button>
                    <button
                      className="link danger"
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
                      style={{ fontSize: "12px", padding: "4px 8px", borderRadius: "4px", border: "1px solid var(--border)", background: "transparent", cursor: "pointer" }}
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
            <h3 className="sidebar-section-title">Remote Branches</h3>
            <ul className="list">
              {remote.map((b) => (
                <li key={b.full_name} style={{ padding: "10px 12px", borderRadius: "6px", marginBottom: "4px", display: "flex", alignItems: "center", gap: "8px" }}>
                  <span className="grow" style={{ fontSize: "13px" }}>{b.name}</span>
                  <button
                    className="link"
                    onClick={() => void run(() => refs.checkoutBranch(repo, b.name, true))}
                    style={{ fontSize: "12px", padding: "4px 8px", borderRadius: "4px", border: "1px solid var(--border)", background: "transparent", cursor: "pointer" }}
                  >
                    Check out
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="sidebar-section">
          <h3 className="sidebar-section-title">Tags</h3>
          {tags.data?.length === 0 && <EmptyState>No tags.</EmptyState>}
          <ul className="list">
            {tags.data?.map((t) => (
              <li key={t.name} style={{ padding: "10px 12px", borderRadius: "6px", marginBottom: "4px", display: "flex", alignItems: "center", gap: "8px" }}>
                <span className="grow" title={t.subject} style={{ fontSize: "13px" }}>{t.name}</span>
                {t.annotated && <span className="badge" style={{ fontSize: "11px", padding: "2px 6px" }}>annotated</span>}
                <button
                  className="link danger"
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
                  style={{ fontSize: "12px", padding: "4px 8px", borderRadius: "4px", border: "1px solid var(--border)", background: "transparent", cursor: "pointer" }}
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className="sidebar-section">
          <h3 className="sidebar-section-title">Stashes</h3>
          {stashes.data?.length === 0 && <EmptyState>No stashes.</EmptyState>}
          <ul className="list">
            {stashes.data?.map((s) => (
              <StashRow key={s.index} repo={repo!} index={s.index} label={s.subject || s.name} />
            ))}
          </ul>
        </div>

        <div className="sidebar-section">
          <h3 className="sidebar-section-title">Remotes</h3>
          {remotes.data?.length === 0 && <EmptyState>No remotes. Add one, or migrate to GitHub.</EmptyState>}
          <ul className="list">
            {remotes.data?.map((r) => (
              <li key={r.name} title={r.fetch_url} style={{ padding: "10px 12px", borderRadius: "6px", marginBottom: "4px" }}>
                <span className="grow" style={{ fontSize: "13px" }}>{r.name} <span className="muted mono" style={{ fontSize: "12px" }}>{baseName(r.fetch_url)}</span></span>
              </li>
            ))}
          </ul>
        </div>

        {worktrees.data && worktrees.data.length > 1 && (
          <div className="sidebar-section">
            <h3 className="sidebar-section-title">Worktrees</h3>
            <ul className="list">
              {worktrees.data.map((w) => (
                <li key={w.path} title={w.path} style={{ padding: "10px 12px", borderRadius: "6px", marginBottom: "4px" }}>
                  <span className="grow" style={{ fontSize: "13px" }}>{w.branch ?? (w.detached ? "detached" : "bare")} <span className="muted" style={{ fontSize: "12px" }}>{baseName(w.path)}</span></span>
                  {w.locked && <span className="badge" style={{ fontSize: "11px", padding: "2px 6px" }}>locked</span>}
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
    <li style={{ display: "block" }}>
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        <span className="grow" title={label}>{label}</span>
        <button className="link" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          {open ? "Hide files" : "Files…"}
        </button>
        <button className="link" onClick={() => void run(() => refs.applyStash(repo, index, false))}>Apply</button>
        <button className="link" onClick={() => void run(() => refs.applyStash(repo, index, true))}>Pop</button>
        <button
          className="link danger"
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
      {open && (
        <div style={{ marginTop: 6, paddingLeft: 8 }} aria-label={`Files in stash ${index}`}>
          {files.isLoading && <p className="muted">Reading files…</p>}
          {files.data?.length === 0 && <p className="muted">This stash changes no files.</p>}
          {files.data?.map((path) => (
            <label key={path} className="mono" style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12 }}>
              <input type="checkbox" checked={picked.includes(path)} onChange={() => toggle(path)} />
              {path}
            </label>
          ))}
          {files.data && files.data.length > 0 && (
            <button
              className="primary"
              style={{ marginTop: 6 }}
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
          <p className="muted" style={{ fontSize: 12, margin: "4px 0 0" }}>The stash is kept, so you can restore more files later.</p>
        </div>
      )}
    </li>
  );
}
