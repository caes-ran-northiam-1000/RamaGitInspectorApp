import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { repoKey } from "../../hooks/useRepository";
import { stashApplyPaths, stashFiles } from "../../services/git-api/advanced";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { useCommand } from "../../hooks/useCommand";
import { useBranches, useStashes, useTags, useRemotes, useWorktrees } from "../../hooks/useRepository";
import * as refs from "../../services/git-api/refs";
import { EmptyState } from "../common/EmptyState";
import { baseName } from "../../utils/format";
import { StatusBar } from "./StatusBar";
import { FileExplorer } from "../panels/FileExplorer";

export function Sidebar() {
  const repo = useSelectionStore((s) => s.repoPath);
  const branches = useBranches(repo);
  const tags = useTags(repo);
  const stashes = useStashes(repo);
  const remotes = useRemotes(repo);
  const worktrees = useWorktrees(repo);
  const confirm = useDestructiveAction();
  const run = useCommand();
  const [newBranch, setNewBranch] = useState("");

  if (!repo) return <aside className="sidebar" />;
  const local = branches.data?.filter((b) => !b.is_remote) ?? [];
  const remote = branches.data?.filter((b) => b.is_remote) ?? [];

  return (
    <aside className="sidebar" aria-label="Repository navigation">
      <div className="sidebar-content">
        <FileExplorer />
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
            <input aria-label="New branch name" placeholder="New branch name" value={newBranch} onChange={(e) => setNewBranch(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
            <button type="submit" disabled={!newBranch.trim()}>Create</button>
          </div>
        </form>

        <h3 className="section-title">Local branches</h3>
        {local.length === 0 && <EmptyState>No branches yet.</EmptyState>}
        <ul className="list">
          {local.map((b) => (
            <li key={b.full_name} className={b.is_current ? "selected" : undefined}>
              <span className="grow" title={b.subject}>{b.is_current ? "● " : ""}{b.name}</span>
              {b.gone && <span className="badge warn">gone</span>}
              {(b.ahead > 0 || b.behind > 0) && <span className="badge">↑{b.ahead} ↓{b.behind}</span>}
              {!b.is_current && (
                <>
                  <button className="link" onClick={() => void run(() => refs.checkoutBranch(repo, b.name, false))}>Switch</button>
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
                  >
                    Delete
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>

        {remote.length > 0 && (
          <>
            <h3 className="section-title">Remote branches</h3>
            <ul className="list">
              {remote.map((b) => (
                <li key={b.full_name}>
                  <span className="grow">{b.name}</span>
                  <button className="link" onClick={() => void run(() => refs.checkoutBranch(repo, b.name, true))}>Check out</button>
                </li>
              ))}
            </ul>
          </>
        )}

        <h3 className="section-title">Tags</h3>
        {tags.data?.length === 0 && <EmptyState>No tags.</EmptyState>}
        <ul className="list">
          {tags.data?.map((t) => (
            <li key={t.name}>
              <span className="grow" title={t.subject}>{t.name}</span>
              {t.annotated && <span className="badge">annotated</span>}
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
              >
                Delete
              </button>
            </li>
          ))}
        </ul>

        <h3 className="section-title">Stashes</h3>
        {stashes.data?.length === 0 && <EmptyState>No stashes.</EmptyState>}
        <ul className="list">
          {stashes.data?.map((s) => (
            <StashRow key={s.index} repo={repo!} index={s.index} label={s.subject || s.name} />
          ))}
        </ul>

        <h3 className="section-title">Remotes</h3>
        {remotes.data?.length === 0 && <EmptyState>No remotes. Add one, or migrate to GitHub.</EmptyState>}
        <ul className="list">
          {remotes.data?.map((r) => (
            <li key={r.name} title={r.fetch_url}>
              <span className="grow">{r.name} <span className="muted mono">{baseName(r.fetch_url)}</span></span>
            </li>
          ))}
        </ul>

        {worktrees.data && worktrees.data.length > 1 && (
          <>
            <h3 className="section-title">Worktrees</h3>
            <ul className="list">
              {worktrees.data.map((w) => (
                <li key={w.path} title={w.path}>
                  <span className="grow">{w.branch ?? (w.detached ? "detached" : "bare")} <span className="muted">{baseName(w.path)}</span></span>
                  {w.locked && <span className="badge">locked</span>}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
      <div className="sidebar-status">
        <h3 className="section-title">Status ::</h3>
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
