import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBranches, useRemotes, useStashes, useTags, useWorktrees, useStatus, repoKey } from "../../hooks/useRepository";
import { useSelectionStore } from "../../stores/selectionStore";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { useOperation } from "../../hooks/useOperation";
import * as refs from "../../services/git-api/refs";
import * as advanced from "../../services/git-api/advanced";
import { fetchRemote, pullBranch, pushBranch } from "../../services/git-api/sync";
import { EmptyState } from "../common/EmptyState";

type Section = "branches" | "remotes-tags" | "stashes" | "worktrees" | "submodules" | "lfs" | "conflicts";
const SECTIONS: { id: Section; label: string }[] = [
  { id: "branches", label: "Branches" },
  { id: "remotes-tags", label: "Remotes & tags" },
  { id: "stashes", label: "Stashes" },
  { id: "worktrees", label: "Worktrees" },
  { id: "submodules", label: "Submodules" },
  { id: "lfs", label: "Git LFS" },
  { id: "conflicts", label: "Conflicts" },
];

export function ManagementPanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const [section, setSection] = useState<Section>("branches");
  if (!repo) return null;
  return (
    <div className="management-workspace panel">
      <header className="management-header">
        <div>
          <h2>Git management</h2>
          <p className="muted">Manage references, remotes, worktrees, stashes and repository integrations.</p>
        </div>
      </header>
      <nav className="management-tabs" aria-label="Git management sections">
        {SECTIONS.map((item) => (
          <button key={item.id} aria-pressed={section === item.id} onClick={() => setSection(item.id)}>{item.label}</button>
        ))}
      </nav>
      <div className="management-content">
        {section === "branches" && <BranchManager repo={repo} />}
        {section === "remotes-tags" && <RemoteTagManager repo={repo} />}
        {section === "stashes" && <StashManager repo={repo} />}
        {section === "worktrees" && <WorktreeManager repo={repo} />}
        {section === "submodules" && <SubmoduleManager repo={repo} />}
        {section === "lfs" && <LfsManager repo={repo} />}
        {section === "conflicts" && <ConflictWorkbench repo={repo} />}
      </div>
    </div>
  );
}

function BranchManager({ repo }: { repo: string }) {
  const branches = useBranches(repo);
  const remotes = useRemotes(repo);
  const status = useStatus(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const operation = useOperation();
  const [newName, setNewName] = useState("");
  const [start, setStart] = useState("HEAD");
  const [checkout, setCheckout] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [upstreamFor, setUpstreamFor] = useState<string | null>(null);
  const [upstreamValue, setUpstreamValue] = useState("");
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null);
  const [mergeSource, setMergeSource] = useState<string | null>(null);
  const [mergeStrategy, setMergeStrategy] = useState<"merge" | "squash" | "rebase">("merge");

  const local = branches.data?.filter((branch) => !branch.is_remote) ?? [];
  const remoteBranches = branches.data?.filter((branch) => branch.is_remote) ?? [];
  const upstreamOptions = (remoteBranches ?? []).map((branch) => branch.full_name.replace("refs/remotes/", ""));
  const currentBranch = branches.data?.find((b) => b.is_current);
  const isDirty = (status.data?.unstaged?.length ?? 0) > 0 || (status.data?.staged?.length ?? 0) > 0;

  const PROTECTED_BRANCHES = ["main", "master", "develop"];;

  const handleFetch = async () => {
    await operation("Fetch", (opId) => fetchRemote(repo, null, false, opId));
  };

  const handlePull = async (strategy: "fast_forward_only" | "merge" | "rebase") => {
    await operation("Pull", (opId) => pullBranch(repo, strategy, opId));
  };

  const handlePush = async () => {
    await operation("Push", (opId) => pushBranch(repo, "origin", null, false, opId));
  };

  const handleSwitchBranch = async (branchName: string) => {
    if (isDirty) {
      confirm({
        title: "Uncommitted changes",
        description: "You have uncommitted changes. Choose an option:",
        confirmLabel: "Stash and switch",
        destructive: false,
        onConfirm: async () => {
          await run(() => refs.saveStash(repo, "Auto-stash before branch switch", true));
          await run(() => refs.checkoutBranch(repo, branchName, false));
        },
      });
      return;
    }
    await run(() => refs.checkoutBranch(repo, branchName, false));
  };

  const handleDeleteBranch = async (branchName: string) => {
    if (currentBranch?.name === branchName) {
      return;
    }
    if (PROTECTED_BRANCHES.includes(branchName)) {
      confirm({
        title: `Delete protected branch ${branchName}?`,
        description: "This is a protected branch. Deleting it may affect your workflow.",
        confirmLabel: "Delete anyway",
        typeToConfirm: branchName,
        onConfirm: async () => {
          await run(() => refs.deleteBranch(repo, branchName, false));
        },
      });
      return;
    }
    confirm({
      title: `Delete branch ${branchName}?`,
      description: "A backup reference will be created before deletion so you can recover it.",
      confirmLabel: "Delete branch",
      onConfirm: async () => {
        await run(() => refs.deleteBranch(repo, branchName, false));
      },
    });
  };

  const handleMergeBranch = async (source: string) => {
    confirm({
      title: `Merge ${source} into ${currentBranch?.name || "current branch"}?`,
      description: `Strategy: ${mergeStrategy}. This will ${mergeStrategy === "rebase" ? "replay commits on top of" : mergeStrategy === "squash" ? "squash all commits into one on" : "create a merge commit on"} the current branch.`,
      confirmLabel: "Merge",
      destructive: mergeStrategy === "rebase",
      onConfirm: async () => {
        await run(() => refs.mergeBranch(repo, source));
        setMergeSource(null);
      },
    });
  };

  const getSyncStatus = (branch: typeof local[0]) => {
    if (branch.ahead > 0 && branch.behind > 0) return { status: "diverged", label: `↑${branch.ahead} ↓${branch.behind}`, color: "red" };
    if (branch.ahead > 0) return { status: "ahead", label: `↑${branch.ahead}`, color: "yellow" };
    if (branch.behind > 0) return { status: "behind", label: `↓${branch.behind}`, color: "orange" };
    if (branch.upstream) return { status: "synced", label: "Synced", color: "green" };
    return { status: "local", label: "Local only", color: "gray" };
  };

  return (
    <section className="management-section">
      <div className="management-section-heading">
        <div><h3>Branch management</h3><p className="muted">Create, switch, rename, merge and safely remove local branches.</p></div>
        <div className="management-header-actions">
          <span className="badge">{local.length} local · {remoteBranches.length} remote</span>
          <button onClick={handleFetch}>Fetch All</button>
          {currentBranch?.behind > 0 && <button onClick={() => handlePull("fast_forward_only")}>Pull</button>}
          {currentBranch?.ahead > 0 && <button onClick={handlePush}>Push</button>}
        </div>
      </div>
      <form className="management-form" onSubmit={(event) => {
        event.preventDefault();
        if (!newName.trim()) return;
        if (isDirty && checkout) {
          confirm({
            title: "Uncommitted changes",
            description: "You have uncommitted changes. Create the branch without switching, or stash/commit first.",
            confirmLabel: "Create without switching",
            onConfirm: async () => {
              await run(() => refs.createBranch(repo, newName.trim(), start.trim() || null, false));
              setNewName("");
            },
          });
          return;
        }
        void run(() => refs.createBranch(repo, newName.trim(), start.trim() || null, checkout));
        setNewName("");
      }}>
        <label>New branch name<input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="feature/my-change" /></label>
        <label>Start point<input value={start} onChange={(event) => setStart(event.target.value)} placeholder="HEAD, branch, tag or commit" /></label>
        <label className="check-field"><input type="checkbox" checked={checkout} onChange={(event) => setCheckout(event.target.checked)} /> Switch to new branch</label>
        <button className="primary" disabled={!newName.trim()}>Create branch</button>
      </form>

      <h4 className="section-title">Local branches</h4>
      {branches.isLoading && <p className="muted">Reading branches…</p>}
      {local.length === 0 && <EmptyState>No local branches found.</EmptyState>}
      <div className="management-list">
        {local.map((branch) => {
          const syncStatus = getSyncStatus(branch);
          return (
            <article className={`management-item ${branch.is_current ? "current" : ""} ${expandedBranch === branch.name ? "expanded" : ""}`} key={branch.full_name}>
              <div className="management-item-main" onClick={() => setExpandedBranch(expandedBranch === branch.name ? null : branch.name)}>
                <strong>{branch.is_current ? "● " : ""}{branch.name}</strong>
                <span className="muted">{branch.subject || branch.oid.slice(0, 8)}</span>
                <span className={`badge badge-${syncStatus.color}`}>{syncStatus.label}</span>
                {PROTECTED_BRANCHES.includes(branch.name) && <span className="badge badge-protected">Protected</span>}
                {branch.gone && <span className="badge warn">upstream gone</span>}
              </div>
              <div className="management-actions">
                {!branch.is_current && <button onClick={() => handleSwitchBranch(branch.name)}>Switch</button>}
                <button onClick={() => { setRenaming(branch.name); setRenameValue(branch.name); }}>Rename</button>
                <button onClick={() => { setUpstreamFor(branch.name); setUpstreamValue(branch.upstream ?? upstreamOptions[0] ?? ""); }}>Upstream</button>
                <button onClick={() => { setMergeSource(branch.name); }}>Merge into current</button>
                {!branch.is_current && <button className="danger" onClick={() => handleDeleteBranch(branch.name)}>Delete</button>}
              </div>
              {renaming === branch.name && <form className="inline-edit" onSubmit={(event) => {
                event.preventDefault();
                if (renameValue.trim() && renameValue.trim() !== branch.name) {
                  void run(() => refs.renameBranch(repo, branch.name, renameValue.trim()));
                }
                setRenaming(null);
              }}>
                <input aria-label="New branch name" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} />
                <button className="primary" type="submit" disabled={!renameValue.trim() || renameValue.trim() === branch.name}>Save name</button>
                <button type="button" onClick={() => setRenaming(null)}>Cancel</button>
              </form>}
              {upstreamFor === branch.name && <form className="inline-edit" onSubmit={(event) => {
                event.preventDefault();
                if (upstreamValue) void run(() => refs.setUpstream(repo, branch.name, upstreamValue));
                setUpstreamFor(null);
              }}>
                <select aria-label={`Upstream for ${branch.name}`} value={upstreamValue} onChange={(event) => setUpstreamValue(event.target.value)}>
                  <option value="">Choose remote branch…</option>
                  {upstreamOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
                <button className="primary" type="submit" disabled={!upstreamValue}>Set upstream</button>
                <button type="button" onClick={() => setUpstreamFor(null)}>Cancel</button>
              </form>}
              {expandedBranch === branch.name && (
                <div className="branch-detail">
                  <div className="branch-detail-info">
                    <div className="branch-detail-row"><span className="muted">Upstream:</span><span>{branch.upstream || "None"}</span></div>
                    <div className="branch-detail-row"><span className="muted">Last commit:</span><span className="mono">{branch.oid.slice(0, 8)}</span></div>
                    {branch.gone && <div className="branch-detail-row warn"><span className="muted">Upstream gone</span></div>}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>

      <h4 className="section-title">Remote-tracking branches</h4>
      {remoteBranches.length === 0 && <p className="muted">No remote branches. Fetch a remote to populate this list.</p>}
      <div className="management-list">
        {remoteBranches.map((branch) => (
          <article className="management-item" key={branch.full_name}>
            <div className="management-item-main"><strong>{branch.name}</strong><span className="muted">{branch.subject}</span></div>
            <div className="management-actions">
              <button onClick={() => handleSwitchBranch(branch.name)}>Create tracking branch</button>
            </div>
          </article>
        ))}
      </div>
      {remotes.data?.length === 0 && <p className="muted">Add a remote in Remotes &amp; tags, then fetch it to see remote-tracking branches.</p>}

      {mergeSource && (
        <div className="merge-strategy-dialog">
          <h4>Merge {mergeSource} into {currentBranch?.name || "current branch"}</h4>
          <div className="merge-strategy-select">
            <label><input type="radio" name="merge-strategy" value="merge" checked={mergeStrategy === "merge"} onChange={(e) => setMergeStrategy(e.target.value as any)} /> Merge commit (preserves history)</label>
            <label><input type="radio" name="merge-strategy" value="squash" checked={mergeStrategy === "squash"} onChange={(e) => setMergeStrategy(e.target.value as any)} /> Squash merge (single commit)</label>
            <label><input type="radio" name="merge-strategy" value="rebase" checked={mergeStrategy === "rebase"} onChange={(e) => setMergeStrategy(e.target.value as any)} /> Rebase (rewrites history)</label>
          </div>
          <div className="merge-dialog-actions">
            <button onClick={() => setMergeSource(null)}>Cancel</button>
            <button className="primary" onClick={() => handleMergeBranch(mergeSource)}>Merge</button>
          </div>
        </div>
      )}
    </section>
  );
}

function RemoteTagManager({ repo }: { repo: string }) {
  const remotes = useRemotes(repo);
  const tags = useTags(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [remoteName, setRemoteName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [tagName, setTagName] = useState("");
  const [tagTarget, setTagTarget] = useState("HEAD");
  const [tagMessage, setTagMessage] = useState("");
  const [tagRemote, setTagRemote] = useState("");
  const [editRemote, setEditRemote] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [renameRemote, setRenameRemote] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  useEffect(() => {
    if (!tagRemote && remotes.data?.[0]) setTagRemote(remotes.data[0].name);
  }, [tagRemote, remotes.data]);

  return (
    <section className="management-section">
      <div className="management-section-heading"><div><h3>Remote and tag management</h3><p className="muted">Configure endpoints, prune stale tracking refs and publish or remove tags.</p></div></div>
      <h4 className="section-title">Remotes</h4>
      <form className="management-form" onSubmit={(event) => {
        event.preventDefault();
        if (remoteName.trim() && remoteUrl.trim()) void run(() => refs.addRemote(repo, remoteName.trim(), remoteUrl.trim()));
      }}>
        <label>Remote name<input value={remoteName} onChange={(event) => setRemoteName(event.target.value)} placeholder="upstream" /></label>
        <label>Fetch URL<input value={remoteUrl} onChange={(event) => setRemoteUrl(event.target.value)} placeholder="https://github.com/owner/repo.git" /></label>
        <button className="primary" disabled={!remoteName.trim() || !remoteUrl.trim()}>Add remote</button>
      </form>
      {remotes.data?.length === 0 && <EmptyState>No remotes configured.</EmptyState>}
      <div className="management-list">
        {remotes.data?.map((remote) => (
          <article className="management-item" key={remote.name}>
            <div className="management-item-main">
              <strong>{remote.name}</strong>
              <span className="mono muted remote-url" title={remote.fetch_url}>{remote.fetch_url}</span>
              {remote.push_url && <span className="muted">Push: {remote.push_url}</span>}
            </div>
            <div className="management-actions">
              <button onClick={() => { setEditRemote(remote.name); setEditUrl(remote.fetch_url); }}>Edit URL</button>
              <button onClick={() => { setRenameRemote(remote.name); setRenameValue(remote.name); }}>Rename</button>
              <button onClick={() => confirm({
                title: `Prune stale refs for ${remote.name}?`,
                description: "This removes remote-tracking branches that the server no longer advertises. The remote itself and local branches are not changed.",
                confirmLabel: "Prune stale refs",
                onConfirm: async () => { await run(() => refs.pruneRemote(repo, remote.name)); },
              })}>Prune refs</button>
              <button className="danger" onClick={() => confirm({
                title: `Remove remote ${remote.name}?`,
                description: "This removes the remote configuration and its remote-tracking references. It does not delete anything from the server.",
                confirmLabel: "Remove remote",
                onConfirm: async () => { await run(() => refs.removeRemote(repo, remote.name)); },
              })}>Remove</button>
            </div>
            {editRemote === remote.name && <form className="inline-edit" onSubmit={(event) => {
              event.preventDefault();
              if (editUrl.trim()) void run(() => refs.setRemoteUrl(repo, remote.name, editUrl.trim()));
              setEditRemote(null);
            }}>
              <input aria-label={`Fetch URL for ${remote.name}`} value={editUrl} onChange={(event) => setEditUrl(event.target.value)} />
              <button className="primary" type="submit" disabled={!editUrl.trim()}>Save URL</button>
              <button type="button" onClick={() => setEditRemote(null)}>Cancel</button>
            </form>}
            {renameRemote === remote.name && <form className="inline-edit" onSubmit={(event) => {
              event.preventDefault();
              if (renameValue.trim() && renameValue.trim() !== remote.name) void run(() => refs.renameRemote(repo, remote.name, renameValue.trim()));
              setRenameRemote(null);
            }}>
              <input aria-label="New remote name" value={renameValue} onChange={(event) => setRenameValue(event.target.value)} />
              <button className="primary" type="submit" disabled={!renameValue.trim() || renameValue.trim() === remote.name}>Save name</button>
              <button type="button" onClick={() => setRenameRemote(null)}>Cancel</button>
            </form>}
          </article>
        ))}
      </div>

      <h4 className="section-title">Tags</h4>
      <form className="management-form" onSubmit={(event) => {
        event.preventDefault();
        if (tagName.trim()) void run(() => refs.createTag(repo, tagName.trim(), tagTarget.trim() || null, tagMessage.trim() || null));
      }}>
        <label>Tag name<input value={tagName} onChange={(event) => setTagName(event.target.value)} placeholder="v1.2.0" /></label>
        <label>Target<input value={tagTarget} onChange={(event) => setTagTarget(event.target.value)} placeholder="HEAD" /></label>
        <label>Annotation message (optional)<input value={tagMessage} onChange={(event) => setTagMessage(event.target.value)} placeholder="Release notes / tag message" /></label>
        <button className="primary" disabled={!tagName.trim()}>Create tag</button>
      </form>
      {tags.data?.length === 0 && <EmptyState>No tags in this repository.</EmptyState>}
      <div className="management-list">
        {tags.data?.map((tag) => (
          <article className="management-item" key={tag.name}>
            <div className="management-item-main"><strong>{tag.name}</strong><span className="muted">{tag.subject || tag.oid.slice(0, 10)}</span>{tag.annotated && <span className="badge">annotated</span>}</div>
            <div className="management-actions">
              <button disabled={!remotes.data?.length} onClick={() => void run(() => refs.pushTag(repo, tagRemote || remotes.data![0].name, tag.name))}>Push tag</button>
              <button className="danger" onClick={() => confirm({
                title: `Delete local tag ${tag.name}?`,
                description: "Rama creates a recovery backup before removing this local tag. Remote copies are not affected.",
                confirmLabel: "Delete local tag",
                onConfirm: async () => { await run(() => refs.deleteTag(repo, tag.name)); },
              })}>Delete local</button>
              <button className="danger" disabled={!remotes.data?.length} onClick={() => confirm({
                title: `Delete ${tagRemote || remotes.data?.[0]?.name}/${tag.name}?`,
                description: "This deletes the tag from the selected remote. This cannot be undone by the local recovery backup.",
                confirmLabel: "Delete remote tag",
                typeToConfirm: tag.name,
                onConfirm: async () => { await run(() => refs.deleteRemoteTag(repo, tagRemote || remotes.data![0].name, tag.name)); },
              })}>Delete remote copy</button>
            </div>
          </article>
        ))}
      </div>
      {remotes.data && remotes.data.length > 0 && (
        <label className="management-inline-select">Tag remote
          <select value={tagRemote} onChange={(event) => setTagRemote(event.target.value)}>
            {remotes.data.map((remote) => <option key={remote.name} value={remote.name}>{remote.name}</option>)}
          </select>
        </label>
      )}
    </section>
  );
}

function StashManager({ repo }: { repo: string }) {
  const stashes = useStashes(repo);
  const status = useStatus(repo);
  const run = useCommand();
  const [message, setMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const [picked, setPicked] = useState<Record<number, string[]>>({});
  const modified = (status.data?.unstaged ?? []).length + (status.data?.staged ?? []).length + (status.data?.untracked ?? []).length;

  return (
    <section className="management-section">
      <div className="management-section-heading"><div><h3>Stash workbench</h3><p className="muted">Save working changes, selectively restore files and retain or drop snapshots.</p></div><span className="badge">{stashes.data?.length ?? 0} stashes</span></div>
      <form className="management-form" onSubmit={(event) => {
        event.preventDefault();
        void run(() => refs.saveStash(repo, message.trim() || null, includeUntracked));
      }}>
        <label>Stash message<input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Work in progress" /></label>
        <label className="check-field"><input type="checkbox" checked={includeUntracked} onChange={(event) => setIncludeUntracked(event.target.checked)} /> Include untracked files</label>
        <button className="primary" disabled={modified === 0}>Save working tree ({modified} changed paths)</button>
      </form>
      {stashes.data?.length === 0 && <EmptyState>No stashes are currently saved.</EmptyState>}
      <div className="management-list">
        {stashes.data?.map((stash) => (
          <StashWorkbenchRow key={stash.name} repo={repo} index={stash.index} name={stash.name} subject={stash.subject}
            open={openIndex === stash.index}
            onToggle={() => setOpenIndex((current) => current === stash.index ? null : stash.index)}
            picked={picked[stash.index] ?? []}
            onPicked={(paths) => setPicked((previous) => ({ ...previous, [stash.index]: paths }))} />
        ))}
      </div>
    </section>
  );
}

function StashWorkbenchRow({ repo, index, name, subject, open, onToggle, picked, onPicked }: {
  repo: string; index: number; name: string; subject: string; open: boolean; onToggle: () => void;
  picked: string[]; onPicked: (paths: string[]) => void;
}) {
  const run = useCommand();
  const confirm = useDestructiveAction();
  const files = useQuery({ queryKey: repoKey(repo, "stash-files", name), queryFn: () => advanced.stashFiles(repo, index), enabled: open });
  const toggle = (path: string) => onPicked(picked.includes(path) ? picked.filter((item) => item !== path) : [...picked, path]);
  return (
    <article className="management-item">
      <div className="management-item-main"><strong>{name}</strong><span className="muted">{subject}</span></div>
      <div className="management-actions">
        <button onClick={onToggle}>{open ? "Hide files" : "Inspect files"}</button>
        <button onClick={() => void run(() => refs.applyStash(repo, index, false))}>Apply and keep</button>
        <button onClick={() => confirm({
          title: `Pop ${name}?`,
          description: "Git applies the changes and removes the stash only if the apply succeeds. The stash backup is not kept after a successful pop.",
          confirmLabel: "Pop stash",
          onConfirm: async () => { await run(() => refs.applyStash(repo, index, true)); },
        })}>Pop</button>
        <button className="danger" onClick={() => confirm({
          title: `Drop ${name}?`,
          description: "A recovery reference is written before this stash entry is removed.",
          confirmLabel: "Drop stash",
          onConfirm: async () => { await run(() => refs.dropStash(repo, index)); },
        })}>Drop</button>
      </div>
      {open && <div className="stash-file-picker">
        {files.isLoading && <p className="muted">Reading stashed paths…</p>}
        {files.data?.map((path) => (
          <label key={path} className="check-field">
            <input type="checkbox" checked={picked.includes(path)} onChange={() => toggle(path)} />{path}
          </label>
        ))}
        {files.data?.length === 0 && <p className="muted">This stash has no file changes.</p>}
        <button className="primary" disabled={!picked.length} onClick={() => void run(() => advanced.stashApplyPaths(repo, index, picked))}>Restore {picked.length} selected paths (keep stash)</button>
      </div>}
    </article>
  );
}

function WorktreeManager({ repo }: { repo: string }) {
  const worktrees = useWorktrees(repo);
  const branches = useBranches(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [path, setPath] = useState("");
  const [choice, setChoice] = useState("__new__");
  const [newBranch, setNewBranch] = useState("");
  const [detached, setDetached] = useState(false);
  const local = branches.data?.filter((branch) => !branch.is_remote) ?? [];

  return (
    <section className="management-section">
      <div className="management-section-heading"><div><h3>Worktree manager</h3><p className="muted">Create independent working directories linked to this repository.</p></div><span className="badge">{worktrees.data?.length ?? 0} worktrees</span></div>
      <form className="management-form" onSubmit={(event) => {
        event.preventDefault();
        if (!path.trim()) return;
        void run(() => refs.addWorktree(repo, path.trim(), detached || choice === "__new__" ? null : choice, choice === "__new__" && !detached ? newBranch.trim() : null));
      }}>
        <label>Worktree directory<input value={path} onChange={(event) => setPath(event.target.value)} placeholder="/path/to/another-checkout" /></label>
        <label>Checkout mode
          <select value={detached ? "__detached__" : choice} onChange={(event) => {
            setDetached(event.target.value === "__detached__");
            if (event.target.value !== "__detached__") setChoice(event.target.value);
          }}>
            <option value="__new__">Create a new branch</option>
            <option value="__detached__">Detached HEAD</option>
            {local.map((branch) => <option key={branch.name} value={branch.name}>Existing branch · {branch.name}</option>)}
          </select>
        </label>
        {choice === "__new__" && !detached && <label>New branch name<input value={newBranch} onChange={(event) => setNewBranch(event.target.value)} placeholder="feature/parallel-work" /></label>}
        <button className="primary" disabled={!path.trim() || (choice === "__new__" && !detached && !newBranch.trim())}>Add worktree</button>
      </form>
      {worktrees.data?.map((item) => (
        <article className="management-item" key={item.path}>
          <div className="management-item-main"><strong>{item.branch ?? (item.detached ? "Detached HEAD" : "Bare worktree")}</strong><span className="mono muted">{item.path}</span><span className="muted">{item.head?.slice(0, 10) ?? "No HEAD"}</span></div>
          <div className="management-actions">
            {item.locked && <span className="badge warn">locked</span>}
            {item.prunable && <span className="badge warn">prunable</span>}
            {worktrees.data?.length > 1 && <button className="danger" disabled={item.path === repo} onClick={() => confirm({
              title: `Remove worktree at ${item.path}?`,
              description: "Git refuses to remove a worktree with uncommitted changes. Commit or stash those changes first. This does not delete the branch.",
              confirmLabel: "Remove worktree",
              onConfirm: async () => { await run(() => refs.removeWorktree(repo, item.path)); },
            })}>Remove</button>}
          </div>
        </article>
      ))}
    </section>
  );
}

function SubmoduleManager({ repo }: { repo: string }) {
  const query = useQuery({ queryKey: repoKey(repo, "submodules"), queryFn: () => advanced.submodulesList(repo) });
  const run = useCommand();
  const entries = query.data ?? [];
  return (
    <section className="management-section">
      <div className="management-section-heading"><div><h3>Submodule manager</h3><p className="muted">Inspect pinned submodule commits and initialize or update nested repositories.</p></div><span className="badge">{entries.length} submodules</span></div>
      <div className="row">
        <button className="primary" onClick={() => void run(() => advanced.submoduleUpdate(repo, null))}>Initialize / update all recursively</button>
        <button onClick={() => void query.refetch()}>Refresh status</button>
      </div>
      {query.isLoading && <p className="muted">Reading submodule status…</p>}
      {entries.length === 0 && <EmptyState>No submodules are registered in this repository.</EmptyState>}
      <div className="management-list">
        {entries.map((item) => (
          <article className="management-item" key={item.path}>
            <div className="management-item-main"><strong>{item.path}</strong><span className="mono muted">{item.sha.slice(0, 12)}</span><span className="muted">{item.describe ?? "Pinned commit"}</span><span className={item.state === "clean" ? "badge ok" : "badge warn"}>{item.state}</span></div>
            <div className="management-actions">
              <button onClick={() => void run(() => advanced.submoduleUpdate(repo, item.path))}>{item.state === "uninitialized" ? "Initialize" : "Update"}</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function LfsManager({ repo }: { repo: string }) {
  const query = useQuery({ queryKey: repoKey(repo, "lfs"), queryFn: () => advanced.lfsStatus(repo) });
  const remotes = useRemotes(repo);
  const run = useCommand();
  const [pattern, setPattern] = useState("");
  const [remote, setRemote] = useState("");
  useEffect(() => { if (!remote && remotes.data?.[0]) setRemote(remotes.data[0].name); }, [remote, remotes.data]);
  const status = query.data;

  return (
    <section className="management-section">
      <div className="management-section-heading"><div><h3>Git LFS</h3><p className="muted">Manage large-file patterns, repository hooks and LFS object transfer.</p></div>
        {status?.installed ? <span className="badge ok">Installed</span> : <span className="badge warn">Not detected</span>}
      </div>
      {query.isLoading && <p className="muted">Inspecting Git LFS…</p>}
      {status && <div className="lfs-summary">
        <div><span className="muted">Version</span><strong>{status.version ?? "Unavailable"}</strong></div>
        <div><span className="muted">Tracked files</span><strong>{status.tracked_files ?? "Unknown"}</strong></div>
        <div><span className="muted">Patterns</span><strong>{status.patterns.length}</strong></div>
      </div>}
      {!status?.installed && <div className="management-callout"><p>Git LFS is not available through the configured Git installation. Install Git LFS separately, then refresh. Once available, install repository-local hooks here.</p><button onClick={() => void query.refetch()}>Recheck availability</button></div>}
      {status?.installed && <div className="row"><button onClick={() => void run(() => advanced.lfsInstallLocal(repo))}>Install hooks for this repository</button><button onClick={() => void run(() => advanced.lfsPull(repo, remote || null))}>Pull required LFS objects</button><button onClick={() => void run(() => advanced.lfsPushAll(repo, remote))} disabled={!remote}>Push all LFS objects</button></div>}
      <h4 className="section-title">Tracked patterns (.gitattributes)</h4>
      <form className="management-form" onSubmit={(event) => {
        event.preventDefault();
        if (pattern.trim()) void run(() => advanced.lfsTrack(repo, pattern.trim()));
      }}>
        <label>Pattern<input value={pattern} onChange={(event) => setPattern(event.target.value)} placeholder="*.psd or assets/**/*.zip" /></label>
        <button className="primary" disabled={!status?.installed || !pattern.trim()}>Track pattern</button>
      </form>
      {status?.patterns.length === 0 && <p className="muted">No LFS patterns are currently configured in the root .gitattributes file.</p>}
      {status?.patterns.map((item) => <div className="management-item" key={item}><strong className="mono">{item}</strong><div className="management-actions"><button className="danger" disabled={!status.installed} onClick={() => void run(() => advanced.lfsUntrack(repo, item))}>Stop tracking</button></div></div>)}
      {remotes.data && remotes.data.length > 0 && <label className="management-inline-select">LFS remote
        <select value={remote} onChange={(event) => setRemote(event.target.value)}>{remotes.data.map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}</select>
      </label>}
    </section>
  );
}

function ConflictWorkbench({ repo }: { repo: string }) {
  const run = useCommand();
  const query = useQuery({ queryKey: repoKey(repo, "conflicts"), queryFn: () => advanced.conflictsList(repo) });
  const [selected, setSelected] = useState<string | null>(null);
  const [content, setContent] = useState("");
  const path = selected && query.data?.includes(selected) ? selected : query.data?.[0] ?? null;
  const sides = useQuery({
    queryKey: repoKey(repo, "conflict-sides", path ?? ""),
    queryFn: () => advanced.conflictSides(repo, path!),
    enabled: Boolean(path),
  });

  useEffect(() => { setContent(sides.data?.working ?? ""); }, [sides.data?.path, sides.data?.working]);
  const hasMarkers = content.split("\n").some((line) => line.startsWith("<<<<<<< ") || line.startsWith("=======") || line.startsWith(">>>>>>> "));

  return (
    <section className="management-section">
      <div className="management-section-heading"><div><h3>Conflict resolution workbench</h3><p className="muted">Inspect base, ours and theirs, edit the working result and stage only after marker checks pass.</p></div><span className="badge warn">{query.data?.length ?? 0} unresolved</span></div>
      {query.isLoading && <p className="muted">Checking for conflicts…</p>}
      {query.data?.length === 0 && <EmptyState>No unresolved conflicts. This workspace becomes active when a merge, rebase or cherry-pick pauses.</EmptyState>}
      {path && <div className="conflict-editor-layout">
        <div>
          <label>Conflicted file<select value={path} onChange={(event) => setSelected(event.target.value)}>{query.data?.map((item) => <option key={item} value={item}>{item}</option>)}</select></label>
          {sides.isLoading && <p className="muted">Reading index stages…</p>}
          {sides.data && <>
            {sides.data.is_binary
              ? <p className="management-callout">This is a binary conflict. Resolve by choosing one entire side.</p>
              : <div className="conflict-stage-grid">
                <div><h4>Base</h4><pre>{sides.data.base ?? "(not present)"}</pre></div>
                <div><h4>Ours</h4><pre>{sides.data.ours ?? "(deleted on our side)"}</pre></div>
                <div><h4>Theirs</h4><pre>{sides.data.theirs ?? "(deleted on their side)"}</pre></div>
              </div>}
            <div className="management-actions">
              <button onClick={() => void run(() => advanced.conflictTakeSide(repo, path, "ours"))}>Take ours</button>
              <button onClick={() => void run(() => advanced.conflictTakeSide(repo, path, "theirs"))}>Take theirs</button>
            </div>
            {!sides.data.is_binary && <>
              <label className="conflict-editor-label">Merged working result
                <textarea spellCheck={false} value={content} onChange={(event) => setContent(event.target.value)} rows={18} />
              </label>
              {hasMarkers && <p className="badge warn">Conflict markers remain. Remove all markers before staging.</p>}
              <button className="primary" disabled={hasMarkers || content.length > 8 * 1024 * 1024}
                onClick={() => void run(() => advanced.conflictSaveResolution(repo, path, content))}>Save resolution and stage</button>
            </>}
          </>}
        </div>
      </div>}
    </section>
  );
}
