import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useBranches, useRemotes, useStashes, useWorktrees, useStatus, repoKey } from "../../hooks/useRepository";
import { useSelectionStore } from "../../stores/selectionStore";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { useOperation } from "../../hooks/useOperation";
import * as refs from "../../services/git-api/refs";
import * as advanced from "../../services/git-api/advanced";
import { compareRefs } from "../../services/git-api/history";
import { fetchRemote, pullBranch, pushBranch } from "../../services/git-api/sync";
import { EmptyState } from "../common/EmptyState";
import { WorktreeTaskManager } from "./WorktreeTaskManager";

type Section = "branches" | "remotes-tags" | "stashes" | "worktrees" | "tasks" | "submodules" | "lfs" | "conflicts";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "branches", label: "Branches" },
  { id: "remotes-tags", label: "Remotes & Tags" },
  { id: "stashes", label: "Stashes" },
  { id: "worktrees", label: "Worktrees" },
  { id: "tasks", label: "Tasks" },
  { id: "submodules", label: "Submodules" },
  { id: "lfs", label: "Git LFS" },
  { id: "conflicts", label: "Conflicts" },
];

export function ManagementPanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const [section, setSection] = useState<Section>("branches");
  if (!repo) return null;
  
  return (
    <div className="management-panel panel">
      <div className="management-panel-header">
        <div>
          <h2>Git Management</h2>
          <p className="muted">Manage references, remotes, and repository integrations</p>
        </div>
      </div>

      <nav className="management-panel-nav">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            className={`management-nav-item ${section === item.id ? 'active' : ''}`}
            onClick={() => setSection(item.id)}
          >
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="management-panel-content">
        {section === "branches" && <BranchManager repo={repo} />}
        {section === "remotes-tags" && <RemoteTagManager repo={repo} />}
        {section === "stashes" && <StashManager repo={repo} />}
        {section === "worktrees" && <WorktreeManager repo={repo} />}
        {section === "tasks" && <WorktreeTaskManager repo={repo} />}
        {section === "submodules" && <SubmoduleManager repo={repo} />}
        {section === "lfs" && <LfsManager repo={repo} />}
        {section === "conflicts" && <ConflictWorkbench repo={repo} />}
      </div>
    </div>
  );
}

function BranchManager({ repo }: { repo: string }) {
  const branches = useBranches(repo);
  const status = useStatus(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const operation = useOperation();
  const queryClient = useQueryClient();
  const [newName, setNewName] = useState("");
  const [start, setStart] = useState("HEAD");
  const [checkout, setCheckout] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [upstreamFor, setUpstreamFor] = useState<string | null>(null);
  const [upstreamValue, setUpstreamValue] = useState("");
  const [expandedBranch, setExpandedBranch] = useState<string | null>(null);
  const [mergeSource, setMergeSource] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState<string>("");
  const [bringOpen, setBringOpen] = useState(false);
  const [bringTarget, setBringTarget] = useState<string | null>(null);
  const [bringSources, setBringSources] = useState<Set<string>>(new Set());

  const local = branches.data?.filter((branch) => !branch.is_remote) ?? [];
  const remoteBranches = branches.data?.filter((branch) => branch.is_remote) ?? [];
  const upstreamOptions = (remoteBranches ?? []).map((branch) => branch.full_name.replace("refs/remotes/", ""));
  const currentBranch = branches.data?.find((b) => b.is_current);
  const isDirty = (status.data?.unstaged?.length ?? 0) > 0 || (status.data?.staged?.length ?? 0) > 0;

  const localComparisons = useQuery({
    queryKey: repoKey(repo, "local-comparisons", expandedBranch ?? ""),
    queryFn: async () => {
      if (!expandedBranch) return null;
      const currentBranchData = local.find((b) => b.name === expandedBranch);
      if (!currentBranchData) return null;

      const comparisons: { [key: string]: { ahead: number; behind: number } } = {};
      for (const otherBranch of local) {
        if (otherBranch.name === expandedBranch) continue;
        try {
          const result = await compareRefs(repo, expandedBranch, otherBranch.name);
          comparisons[otherBranch.name] = {
            ahead: result.left_only,
            behind: result.right_only,
          };
        } catch {
          comparisons[otherBranch.name] = { ahead: 0, behind: 0 };
        }
      }
      return comparisons;
    },
    enabled: Boolean(expandedBranch),
    staleTime: 30_000,
  });

  const PROTECTED_BRANCHES = ["main", "master", "develop"];

  const handleFetch = async () => {
    await operation("Fetch", (opId) => fetchRemote(repo, null, false, opId));
  };

  const handlePull = async (strategy: "fast_forward_only" | "merge" | "rebase") => {
    await operation("Pull", (opId) => pullBranch(repo, strategy, opId, undefined, undefined));
  };

  const handlePush = async () => {
    await operation("Push", (opId) => pushBranch(repo, "origin", null, false, opId));
  };

  const handlePushBranch = async (branchName: string) => {
    const branch = local.find((b) => b.name === branchName);
    if (!branch?.upstream) return;
    const remote = branch.upstream.split('/')[0];
    // Push the branch to its upstream without switching
    await operation("Push", (opId) => pushBranch(repo, remote, branchName, false, opId));
  };

  const handlePullBranch = async (branchName: string) => {
    const branch = local.find((b) => b.name === branchName);
    if (!branch?.upstream) return;
    const remote = branch.upstream.split('/')[0];
    const remoteBranch = branch.upstream.split('/').slice(1).join('/');
    
    // Need to switch to the branch first to pull from its upstream
    const wasCurrent = branch.is_current;
    if (!wasCurrent) {
      if (isDirty) {
        confirm({
          title: "Uncommitted changes",
          description: "You have uncommitted changes. Choose an option:",
          confirmLabel: "Stash and switch",
          destructive: false,
          onConfirm: async () => {
            await run(() => refs.saveStash(repo, "Auto-stash before pull", true));
            await run(() => refs.checkoutBranch(repo, branchName, false));
            await operation("Pull", (opId) => pullBranch(repo, "fast_forward_only", opId, remote, remoteBranch));
          },
        });
        return;
      }
      await run(() => refs.checkoutBranch(repo, branchName, false));
    }
    
    await operation("Pull", (opId) => pullBranch(repo, "fast_forward_only", opId, remote, remoteBranch));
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
    if (currentBranch?.name === branchName) return;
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
    const targetBranchName = mergeTarget || currentBranch?.name || "current branch";
    const targetBranch = branches.data?.find((b) => b.name === targetBranchName);
    
    confirm({
      title: `Merge ${source} into ${targetBranchName}?`,
      description: "This performs a standard Git merge and preserves both branch histories. Use the History workspace for interactive rebase planning.",
      confirmLabel: "Merge",
      destructive: false,
      onConfirm: async () => {
        // Switch to target branch if not current
        const wasCurrent = targetBranch?.is_current;
        if (!wasCurrent) {
          if (isDirty) {
            confirm({
              title: "Uncommitted changes",
              description: "You have uncommitted changes. Choose an option:",
              confirmLabel: "Stash and switch",
              destructive: false,
              onConfirm: async () => {
                await run(() => refs.saveStash(repo, "Auto-stash before merge", true));
                await run(() => refs.checkoutBranch(repo, targetBranchName, false));
                await run(() => refs.mergeBranch(repo, source, undefined));
                await queryClient.invalidateQueries({ queryKey: [repo, "branches"] });
                await queryClient.invalidateQueries({ queryKey: repoKey(repo, "local-comparisons", expandedBranch ?? "") });
                setMergeSource(null);
                setMergeTarget("");
              },
            });
            return;
          }
          await run(() => refs.checkoutBranch(repo, targetBranchName, false));
        }
        
        await run(() => refs.mergeBranch(repo, source, undefined));
        await queryClient.invalidateQueries({ queryKey: [repo, "branches"] });
        await queryClient.invalidateQueries({ queryKey: repoKey(repo, "local-comparisons", expandedBranch ?? "") });
        setMergeSource(null);
        setMergeTarget("");
      },
    });
  };

  const handleBring = async (sources: Set<string>, target: string) => {
    const targetBranch = branches.data?.find((b) => b.full_name === target || b.name === target);
    if (!targetBranch || sources.size === 0) return;
    
    const sourceBranches = Array.from(sources).map(s => branches.data?.find((b) => b.full_name === s || b.name === s)).filter(Boolean);
    
    // Fetch any remote branches first
    for (const sourceBranch of sourceBranches) {
      if (sourceBranch?.is_remote) {
        const remoteName = sourceBranch.full_name.split('/')[2];
        await operation("Fetch", (opId) => fetchRemote(repo, remoteName, false, opId));
      }
    }
    
    const branchNames = sourceBranches.map(b => b?.name).join(", ");
    
    confirm({
      title: `Bring changes from ${branchNames} to ${targetBranch.name}?`,
      description: `This will switch to ${targetBranch.name} and merge ${sources.size} branch${sources.size > 1 ? 'es' : ''} into it one by one. The full history will be preserved.`,
      confirmLabel: "Bring Changes",
      destructive: false,
      onConfirm: async () => {
        // Switch to target branch first
        const wasCurrent = targetBranch.is_current;
        if (!wasCurrent) {
          if (isDirty) {
            confirm({
              title: "Uncommitted changes",
              description: "You have uncommitted changes. Choose an option:",
              confirmLabel: "Stash and switch",
              destructive: false,
              onConfirm: async () => {
                await run(() => refs.saveStash(repo, "Auto-stash before bring", true));
                await run(() => refs.checkoutBranch(repo, targetBranch.name, false));
                
                // Merge each source branch
                for (const sourceBranch of sourceBranches) {
                  if (!sourceBranch) continue;
                  const branchToMerge = sourceBranch.is_remote 
                    ? sourceBranch.full_name.replace("refs/remotes/", "")
                    : sourceBranch.name;
                  await run(() => refs.mergeBranch(repo, branchToMerge, undefined));
                }
                
                await queryClient.invalidateQueries({ queryKey: [repo, "branches"] });
                await queryClient.invalidateQueries({ queryKey: repoKey(repo, "local-comparisons", expandedBranch ?? "") });
                setBringOpen(false);
                setBringTarget(null);
                setBringSources(new Set());
              },
            });
            return;
          }
          await run(() => refs.checkoutBranch(repo, targetBranch.name, false));
        }
        
        // Merge each source branch
        for (const sourceBranch of sourceBranches) {
          if (!sourceBranch) continue;
          const branchToMerge = sourceBranch.is_remote 
            ? sourceBranch.full_name.replace("refs/remotes/", "")
            : sourceBranch.name;
          await run(() => refs.mergeBranch(repo, branchToMerge, undefined));
        }
        
        await queryClient.invalidateQueries({ queryKey: [repo, "branches"] });
        await queryClient.invalidateQueries({ queryKey: repoKey(repo, "local-comparisons", expandedBranch ?? "") });
        setBringOpen(false);
        setBringTarget(null);
        setBringSources(new Set());
      },
    });
  };

  const getSyncStatus = (branch: typeof local[0]) => {
    if (branch.ahead > 0 && branch.behind > 0) return { status: "diverged", label: `Ahead ${branch.ahead}, Behind ${branch.behind}`, color: "danger" };
    if (branch.ahead > 0) return { status: "ahead", label: `Ahead ${branch.ahead}`, color: "warning" };
    if (branch.behind > 0) return { status: "behind", label: `Behind ${branch.behind}`, color: "warning" };
    if (branch.upstream) return { status: "synced", label: "Synced", color: "success" };
    return { status: "local", label: "Local only", color: "muted" };
  };

  return (
    <div className="management-section-content">
      <div className="management-section-header">
        <div>
          <h3>Branches</h3>
          <p className="muted">Create, switch, and manage local branches</p>
        </div>
        <div className="management-header-actions">
          <span className="badge">{local.length} local · {remoteBranches.length} remote</span>

          <button onClick={handleFetch}>Fetch All</button>
          {(currentBranch?.behind ?? 0) > 0 && <button onClick={() => handlePull("fast_forward_only")}>Pull</button>}
          {(currentBranch?.ahead ?? 0) > 0 && <button onClick={handlePush}>Push</button>}
        </div>
      </div>

      <div className="management-card">
        <h4>Create new branch</h4>
        <form className="management-compact-form" onSubmit={(event) => {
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
          <div className="form-row">
            <label className="form-field">
              <span>Branch name</span>
              <input value={newName} onChange={(event) => setNewName(event.target.value)} placeholder="feature/my-change" />
            </label>
            <label className="form-field">
              <span>Start point</span>
              <input value={start} onChange={(event) => setStart(event.target.value)} placeholder="HEAD" />
            </label>
          </div>
          <div className="form-row">
            <label className="check-field">
              <input type="checkbox" checked={checkout} onChange={(event) => setCheckout(event.target.checked)} />
              <span>Switch to new branch</span>
            </label>
            <button className="primary" disabled={!newName.trim()}>Create</button>
          </div>
        </form>
      </div>

      <div className="management-card-list">
        <h4>Local branches</h4>
        {branches.isLoading && <p className="muted">Loading branches...</p>}
        {local.length === 0 && <EmptyState>No local branches found.</EmptyState>}
        {local.map((branch) => {
          const syncStatus = getSyncStatus(branch);
          return (
            <div className={`management-card-item ${branch.is_current ? 'current' : ''} ${expandedBranch === branch.name ? 'expanded' : ''}`} key={branch.full_name}>
              <div className="management-card-item-main" onClick={() => setExpandedBranch(expandedBranch === branch.name ? null : branch.name)}>
                <div className="management-card-item-header">
                  <div className="management-card-item-title">
                    {branch.is_current && <span className="current-indicator">●</span>}
                    <strong>{branch.name}</strong>
                  </div>
                  <span className={`badge badge-${syncStatus.color}`}>{syncStatus.label}</span>
                </div>
                <span className="muted management-card-item-subtitle">{branch.subject || branch.oid.slice(0, 8)}</span>
              </div>
              
              <div className="management-card-item-actions">
                {!branch.is_current && <button onClick={() => handleSwitchBranch(branch.name)}>Switch</button>}
                <button onClick={() => { setRenaming(branch.name); setRenameValue(branch.name); }}>Rename</button>
                <button onClick={() => { setUpstreamFor(branch.name); setUpstreamValue(branch.upstream ?? upstreamOptions[0] ?? ""); }}>Upstream</button>
                {branch.upstream && <button onClick={() => handlePushBranch(branch.name)}>Push to upstream</button>}
                {branch.upstream && <button onClick={() => handlePullBranch(branch.name)}>Pull from upstream</button>}
                <button onClick={() => { setMergeSource(branch.name); setMergeTarget(currentBranch?.name || ""); }}>Merge</button>
                <button className="bring-card-button" onClick={() => { setBringOpen(true); setBringTarget(branch.full_name); setBringSources(new Set()); }}>Bring</button>
                {!branch.is_current && <button className="danger" onClick={() => handleDeleteBranch(branch.name)}>Delete</button>}
              </div>

              {renaming === branch.name && (
                <div className="management-inline-form">
                  <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} placeholder="New name" autoFocus />
                  <button className="primary" onClick={() => {
                    if (renameValue.trim() && renameValue.trim() !== branch.name) void run(() => refs.renameBranch(repo, branch.name, renameValue.trim()));
                    setRenaming(null);
                  }}>Save</button>
                  <button onClick={() => setRenaming(null)}>Cancel</button>
                </div>
              )}

              {upstreamFor === branch.name && (
                <div className="management-inline-form">
                  <select value={upstreamValue} onChange={(event) => setUpstreamValue(event.target.value)}>
                    <option value="">Choose remote branch…</option>
                    {upstreamOptions.map((option) => <option key={option} value={option}>{option}</option>)}
                  </select>
                  <button className="primary" onClick={() => {
                    if (upstreamValue) void run(() => refs.setUpstream(repo, branch.name, upstreamValue));
                    setUpstreamFor(null);
                  }}>Set</button>
                  <button onClick={() => setUpstreamFor(null)}>Cancel</button>
                </div>
              )}

              {expandedBranch === branch.name && (
                <div className="management-card-item-detail">
                  <div className="detail-row"><span className="muted">Upstream:</span><span>{branch.upstream || "None"}</span></div>
                  <div className="detail-row"><span className="muted">Last commit:</span><span className="mono">{branch.oid.slice(0, 8)}</span></div>
                  {branch.upstream && (
                    <div className="detail-row">
                      <span className="muted">Remote sync:</span>
                      <span>
                        {branch.ahead > 0 && `Ahead ${branch.ahead}`}
                        {branch.ahead > 0 && branch.behind > 0 && ", "}
                        {branch.behind > 0 && `Behind ${branch.behind}`}
                        {branch.ahead === 0 && branch.behind === 0 && "Up to date"}
                      </span>
                    </div>
                  )}
                  {localComparisons.data && (
                    <div className="detail-row">
                      <span className="muted">Local branches:</span>
                      <div className="local-branch-comparisons">
                        {local
                          .filter((b) => b.name !== branch.name)
                          .map((otherBranch) => {
                            const comp = localComparisons.data?.[otherBranch.name];
                            if (!comp) return null;
                            const ahead = comp.ahead > 0 ? `Ahead ${comp.ahead}` : "";
                            const behind = comp.behind > 0 ? `Behind ${comp.behind}` : "";
                            const syncStatus = comp.ahead === 0 && comp.behind === 0 ? "Even" : [ahead, behind].filter(Boolean).join(", ");
                            return (
                              <div key={otherBranch.name} className="local-branch-comparison">
                                <span className="mono">{otherBranch.name}:</span>
                                <span className="muted">{syncStatus}</span>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  )}
                  {branch.gone && <div className="detail-row warn"><span className="muted">Upstream gone</span></div>}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {mergeSource && (
        <div className="management-dialog-overlay">
          <div className="management-dialog merge-dialog">
            <div className="merge-dialog-header">
              <div className="merge-icon">⤥</div>
              <div>
                <h4>Merge Branch</h4>
                <p className="muted">Merge <strong>{mergeSource}</strong> into <strong>{mergeTarget || currentBranch?.name || "current branch"}</strong></p>
              </div>
            </div>
            
            <div className="merge-dialog-section">
              <label className="merge-field-label">Target Branch</label>
              <div className="merge-select-wrapper">
                <select 
                  className="merge-select"
                  value={mergeTarget || currentBranch?.name || ""} 
                  onChange={(e) => setMergeTarget(e.target.value)}
                >
                  {local.map((branch) => (
                    <option key={branch.name} value={branch.name}>
                      {branch.name} {branch.is_current ? "(current)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="merge-dialog-section">
              <label className="merge-field-label">Merge behavior</label>
              <p className="muted">Rama performs a standard Git merge here, preserving both branch histories. Interactive rebase is available from History.</p>
            </div>

            <div className="merge-dialog-actions">
              <button className="merge-cancel-button" onClick={() => { setMergeSource(null); setMergeTarget(""); }}>Cancel</button>
              <button className="merge-confirm-button" onClick={() => handleMergeBranch(mergeSource)}>
                <span>Merge</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {bringOpen && (
        <div className="management-dialog-overlay">
          <div className="management-dialog bring-over-dialog">
            <div className="merge-dialog-header">
              <div className="merge-icon">⤥</div>
              <div>
                <h4>Bring Changes</h4>
                <p className="muted">Select multiple branches to bring changes from into <strong>{bringTarget ? branches.data?.find(b => b.full_name === bringTarget)?.name : "selected branch"}</strong></p>
              </div>
            </div>

            <div className="bring-over-section">
              <label className="merge-field-label">Source Branches (bring changes from) - Select multiple</label>
              <div className="bring-over-branch-list">
                {branches.data?.filter((b) => b.full_name !== bringTarget).length === 0 && (
                  <p className="muted">No other branches available.</p>
                )}
                {branches.data?.filter((b) => b.full_name !== bringTarget).map((branch) => (
                  <button
                    key={branch.full_name}
                    className={`bring-over-branch-item ${bringSources.has(branch.full_name) ? "selected" : ""}`}
                    onClick={() => {
                      const newSources = new Set(bringSources);
                      if (newSources.has(branch.full_name)) {
                        newSources.delete(branch.full_name);
                      } else {
                        newSources.add(branch.full_name);
                      }
                      setBringSources(newSources);
                    }}
                  >
                    <div className="bring-over-branch-info">
                      <div className="bring-over-checkbox">
                        {bringSources.has(branch.full_name) && <span>✓</span>}
                      </div>
                      <strong>{branch.name}</strong>
                      <span className={`badge ${branch.is_remote ? "badge-muted" : "badge-accent"}`}>
                        {branch.is_remote ? "Remote" : "Local"}
                      </span>
                    </div>
                    {branch.subject && <span className="muted small">{branch.subject}</span>}
                  </button>
                ))}
              </div>
              <p className="muted small" style={{ marginTop: "12px" }}>
                Target: <strong>{bringTarget ? branches.data?.find(b => b.full_name === bringTarget)?.name : "None"}</strong> · Selected: <strong>{bringSources.size} branch{bringSources.size !== 1 ? 'es' : ''}</strong>
              </p>
            </div>

            <div className="merge-dialog-actions">
              <button className="merge-cancel-button" onClick={() => { setBringOpen(false); setBringTarget(null); setBringSources(new Set()); }}>Cancel</button>
              <button 
                className="merge-confirm-button" 
                onClick={() => bringSources.size > 0 && bringTarget && handleBring(bringSources, bringTarget)}
                disabled={bringSources.size === 0 || !bringTarget}
              >
                <span>Bring Changes ({bringSources.size})</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function RemoteTagManager({ repo }: { repo: string }) {
  const remotes = useRemotes(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [remoteName, setRemoteName] = useState("");
  const [remoteUrl, setRemoteUrl] = useState("");
  const [tagRemote, setTagRemote] = useState("");
  const [editRemote, setEditRemote] = useState<string | null>(null);
  const [editUrl, setEditUrl] = useState("");
  const [renameRemote, setRenameRemote] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  useEffect(() => {
    if (!tagRemote && remotes.data?.[0]) setTagRemote(remotes.data[0].name);
  }, [tagRemote, remotes.data]);

  return (
    <div className="management-section-content">
      <div className="management-section-header">
        <div>
          <h3>Remotes & Tags</h3>
          <p className="muted">Configure endpoints and manage version tags</p>
        </div>
      </div>

      <div className="management-card">
        <h4>Add remote</h4>
        <form className="management-compact-form" onSubmit={(event) => {
          event.preventDefault();
          if (remoteName.trim() && remoteUrl.trim()) void run(() => refs.addRemote(repo, remoteName.trim(), remoteUrl.trim()));
        }}>
          <div className="form-row">
            <label className="form-field">
              <span>Name</span>
              <input value={remoteName} onChange={(event) => setRemoteName(event.target.value)} placeholder="upstream" />
            </label>
            <label className="form-field">
              <span>URL</span>
              <input value={remoteUrl} onChange={(event) => setRemoteUrl(event.target.value)} placeholder="https://github.com/owner/repo.git" />
            </label>
          </div>
          <button className="primary" disabled={!remoteName.trim() || !remoteUrl.trim()}>Add remote</button>
        </form>
      </div>

      <div className="management-card-list">
        <h4>Remotes</h4>
        {remotes.data?.length === 0 && <EmptyState>No remotes configured.</EmptyState>}
        {remotes.data?.map((remote) => (
          <div className="management-card-item" key={remote.name}>
            <div className="management-card-item-main">
              <div className="management-card-item-header">
                <strong>{remote.name}</strong>
              </div>
              <span className="mono muted management-card-item-subtitle">{remote.fetch_url}</span>
            </div>
            <div className="management-card-item-actions">
              <button onClick={() => { setEditRemote(remote.name); setEditUrl(remote.fetch_url); }}>Edit URL</button>
              <button onClick={() => { setRenameRemote(remote.name); setRenameValue(remote.name); }}>Rename</button>
              <button onClick={() => confirm({
                title: `Prune stale refs for ${remote.name}?`,
                description: "This removes remote-tracking branches that the server no longer advertises.",
                confirmLabel: "Prune",
                onConfirm: async () => { await run(() => refs.pruneRemote(repo, remote.name)); },
              })}>Prune</button>
              <button className="danger" onClick={() => confirm({
                title: `Remove remote ${remote.name}?`,
                description: "This removes the remote configuration. It does not delete anything from the server.",
                confirmLabel: "Remove",
                onConfirm: async () => { await run(() => refs.removeRemote(repo, remote.name)); },
              })}>Remove</button>
            </div>
            {editRemote === remote.name && (
              <div className="management-inline-form">
                <input value={editUrl} onChange={(event) => setEditUrl(event.target.value)} placeholder="New URL" autoFocus />
                <button className="primary" onClick={() => {
                  if (editUrl.trim()) void run(() => refs.setRemoteUrl(repo, remote.name, editUrl.trim()));
                  setEditRemote(null);
                }}>Save</button>
                <button onClick={() => setEditRemote(null)}>Cancel</button>
              </div>
            )}
            {renameRemote === remote.name && (
              <div className="management-inline-form">
                <input value={renameValue} onChange={(event) => setRenameValue(event.target.value)} placeholder="New name" autoFocus />
                <button className="primary" onClick={() => {
                  if (renameValue.trim() && renameValue.trim() !== remote.name) void run(() => refs.renameRemote(repo, remote.name, renameValue.trim()));
                  setRenameRemote(null);
                }}>Save</button>
                <button onClick={() => setRenameRemote(null)}>Cancel</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function StashManager({ repo }: { repo: string }) {
  const stashes = useStashes(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [selectedStash, setSelectedStash] = useState<number | null>(null);
  const [selectedPaths, setSelectedPaths] = useState<string[]>([]);
  const [stashMessage, setStashMessage] = useState("");
  const [includeUntracked, setIncludeUntracked] = useState(true);
  const files = useQuery({
    queryKey: repoKey(repo, "stash-files", selectedStash?.toString() ?? ""),
    queryFn: () => advanced.stashFiles(repo, selectedStash!),
    enabled: selectedStash !== null,
  });
  const togglePath = (path: string) => setSelectedPaths((current) => current.includes(path) ? current.filter((item) => item !== path) : [...current, path]);

  return (
    <div className="management-section-content">
      <div className="management-section-header">
        <div><h3>Stashes</h3><p className="muted">Save work in progress, inspect its files and selectively restore changes.</p></div>
      </div>
      <div className="management-card">
        <h4>Save current working tree</h4>
        <form className="management-compact-form" onSubmit={async (event) => {
          event.preventDefault();
          await run(() => refs.saveStash(repo, stashMessage.trim() || null, includeUntracked));
          setStashMessage("");
          await stashes.refetch();
        }}>
          <label className="form-field"><span>Stash message (optional)</span><input value={stashMessage} onChange={(event) => setStashMessage(event.target.value)} placeholder="WIP: describe this work" /></label>
          <label className="check-field"><input type="checkbox" checked={includeUntracked} onChange={(event) => setIncludeUntracked(event.target.checked)} /><span>Include untracked files</span></label>
          <button className="primary" disabled={!stashes.isFetched}>Save stash</button>
        </form>
      </div>
      <div className="management-card-list">
        {stashes.isLoading && <p className="muted">Loading stashes...</p>}
        {stashes.data?.length === 0 && <EmptyState>No stashes.</EmptyState>}
        {stashes.data?.map((stash) => (
          <div className={"management-card-item " + (selectedStash === stash.index ? "expanded" : "")} key={stash.index}>
            <div className="management-card-item-main" onClick={() => { setSelectedStash(selectedStash === stash.index ? null : stash.index); setSelectedPaths([]); }}>
              <div className="management-card-item-header"><strong>stash@{stash.index}</strong></div>
              <span className="management-card-item-subtitle">{stash.subject || stash.name}</span>
            </div>
            <div className="management-card-item-actions">
              <button onClick={() => confirm({
                title: "Apply stash@" + stash.index + "?",
                description: "This restores the stashed changes and original staged/unstaged split. The stash is kept.",
                confirmLabel: "Apply stash",
                onConfirm: async () => { await run(() => refs.applyStash(repo, stash.index, false)); },
              })}>Apply all</button>
              <button onClick={() => confirm({
                title: "Drop stash@" + stash.index + "?",
                description: "This permanently removes the stash. Use Apply first if you need its changes.",
                confirmLabel: "Drop stash",
                onConfirm: async () => { await run(() => refs.dropStash(repo, stash.index)); await stashes.refetch(); if (selectedStash === stash.index) setSelectedStash(null); },
              })}>Drop</button>
            </div>
            {selectedStash === stash.index && (
              <div className="management-card-item-detail">
                {files.isLoading && <p className="muted">Reading files...</p>}
                {files.data?.length === 0 && <p className="muted">This stash changes no files.</p>}
                {files.data?.map((path) => (
                  <label key={path} className="stash-select-path">
                    <input type="checkbox" checked={selectedPaths.includes(path)} onChange={() => togglePath(path)} />
                    <span className="mono">{path}</span>
                  </label>
                ))}
                {files.data && files.data.length > 0 && (
                  <div className="form-row">
                    <span className="muted">{selectedPaths.length} selected</span>
                    <button disabled={selectedPaths.length === 0} onClick={() => confirm({
                      title: "Restore selected stash paths?",
                      description: "Only the selected paths will be applied to the current working tree. Review the result before committing.",
                      confirmLabel: "Restore selected paths",
                      onConfirm: async () => { await run(() => advanced.stashApplyPaths(repo, stash.index, selectedPaths)); setSelectedPaths([]); },
                    })}>Restore selected paths</button>
                  </div>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function WorktreeManager({ repo }: { repo: string }) {
  const worktrees = useWorktrees(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [newPath, setNewPath] = useState("");
  const [newBranch, setNewBranch] = useState("");

  return (
    <div className="management-section-content">
      <div className="management-section-header">
        <div>
          <h3>Worktrees</h3>
          <p className="muted">Manage linked working trees</p>
        </div>
      </div>

      <div className="management-card">
        <h4>Add worktree</h4>
        <form className="management-compact-form" onSubmit={(event) => {
          event.preventDefault();
          if (newPath.trim()) void run(() => refs.addWorktree(repo, newPath.trim(), newBranch.trim() || null, null));
        }}>
          <div className="form-row">
            <label className="form-field">
              <span>Path</span>
              <input value={newPath} onChange={(event) => setNewPath(event.target.value)} placeholder="../repo-worktree" />
            </label>
            <label className="form-field">
              <span>Branch (optional)</span>
              <input value={newBranch} onChange={(event) => setNewBranch(event.target.value)} placeholder="feature/branch" />
            </label>
          </div>
          <button className="primary" disabled={!newPath.trim()}>Add worktree</button>
        </form>
      </div>

      <div className="management-card-list">
        {worktrees.isLoading && <p className="muted">Loading worktrees...</p>}
        {worktrees.data?.length === 0 && <EmptyState>No worktrees.</EmptyState>}
        {worktrees.data?.map((wt) => (
          <div className="management-card-item" key={wt.path}>
            <div className="management-card-item-main">
              <div className="management-card-item-header">
                <strong>{wt.branch}</strong>
                {wt.detached && <span className="badge">Detached</span>}
              </div>
              <span className="mono muted management-card-item-subtitle">{wt.path}</span>
            </div>
            <div className="management-card-item-actions">
              <button className="danger" onClick={() => confirm({
                title: `Remove worktree at ${wt.path}?`,
                description: "This removes the worktree but keeps the branch. Uncommitted changes in the worktree will be lost.",
                confirmLabel: "Remove",
                onConfirm: async () => { await run(() => refs.removeWorktree(repo, wt.path)); },
              })}>Remove</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function SubmoduleManager({ repo }: { repo: string }) {
  const query = useQuery({
    queryKey: repoKey(repo, "submodules"),
    queryFn: () => advanced.submodulesList(repo),
  });
  const operation = useOperation();

  const entries = query.data ?? [];

  return (
    <div className="management-section-content">
      <div className="management-section-header">
        <div>
          <h3>Submodules</h3>
          <p className="muted">Manage nested repositories</p>
        </div>
        <button onClick={() => void query.refetch()}>Refresh status</button>
      </div>

      {query.isLoading && <p className="muted">Inspecting Git submodules...</p>}
      {entries.length === 0 && <EmptyState>No submodules are registered in this repository.</EmptyState>}
      
      <div className="management-card-list">
        {entries.map((entry) => (
          <div className="management-card-item" key={entry.path}>
            <div className="management-card-item-main">
              <div className="management-card-item-header">
                <strong>{entry.path}</strong>
                <span className={`badge ${entry.state === "clean" ? "ok" : "warn"}`}>
                  {entry.state === "clean" ? "Up to date" : entry.state}
                </span>
              </div>
              <span className="mono muted management-card-item-subtitle">{entry.sha.slice(0, 8)}</span>
            </div>
            <div className="management-card-item-actions">
              <button onClick={() => void operation("Update submodule", () => advanced.submoduleUpdate(repo, entry.path))}>Update</button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function LfsManager({ repo }: { repo: string }) {
  const query = useQuery({
    queryKey: repoKey(repo, "lfs-status"),
    queryFn: () => advanced.lfsStatus(repo),
  });
  const run = useCommand();
  const operation = useOperation();
  const [pattern, setPattern] = useState("");
  const [lfsRemote, setLfsRemote] = useState("");
  const status = query.data;

  const track = async () => {
    const value = pattern.trim();
    if (!value) return;
    await run(() => advanced.lfsTrack(repo, value));
    setPattern("");
    await query.refetch();
  };
  const untrack = async (value: string) => {
    await run(() => advanced.lfsUntrack(repo, value));
    await query.refetch();
  };

  return (
    <div className="management-section-content">
      <div className="management-section-header">
        <div><h3>Git LFS</h3><p className="muted">Manage Git Large File Storage patterns and transfer objects.</p></div>
      </div>
      <div className="management-info-grid">
        <div><span className="muted">Version</span><strong>{status?.version ?? "Not detected"}</strong></div>
        <div><span className="muted">Status</span><span className={"badge " + (status?.installed ? "ok" : "warn")}>{status?.installed ? "Installed" : "Not detected"}</span></div>
        <div><span className="muted">Tracked files</span><strong>{status?.tracked_files ?? "Unknown"}</strong></div>
      </div>
      <div className="management-card">
        <h4>Track a pattern</h4>
        <form className="management-compact-form" onSubmit={(event) => { event.preventDefault(); void track(); }}>
          <label className="form-field"><span>File pattern</span><input value={pattern} onChange={(event) => setPattern(event.target.value)} placeholder="*.psd, *.zip" /></label>
          <button className="primary" disabled={!pattern.trim()}>Track</button>
        </form>
      </div>
      <div className="management-card">
        <h4>Tracked patterns</h4>
        {(status?.patterns ?? []).length === 0 && <p className="muted">No LFS patterns are configured.</p>}
        <div className="management-card-list">
          {(status?.patterns ?? []).map((item) => (
            <div className="management-card-item" key={item}>
              <div className="management-card-item-main"><strong className="mono">{item}</strong></div>
              <div className="management-card-item-actions"><button className="danger" onClick={() => void untrack(item)}>Untrack</button></div>
            </div>
          ))}
        </div>
      </div>
      <div className="management-card">
        <h4>Transfer LFS objects</h4>
        <label className="form-field"><span>Remote</span><input value={lfsRemote} onChange={(event) => setLfsRemote(event.target.value)} placeholder="origin" /></label>
        <div className="form-row">
          <button onClick={() => void operation("Pull LFS objects", () => advanced.lfsPull(repo, lfsRemote.trim() || null))}>Pull LFS objects</button>
          <button onClick={() => void operation("Push LFS objects", () => advanced.lfsPushAll(repo, lfsRemote.trim() || "origin"))}>Push all LFS objects</button>
        </div>
      </div>
      <div className="management-card">
        <h4>Install LFS locally</h4>
        <p className="muted">Installs Git LFS filter configuration in this repository.</p>
        <button onClick={() => void operation("Install LFS", () => advanced.lfsInstallLocal(repo))}>Install LFS</button>
      </div>
    </div>
  );
}

function ConflictWorkbench({ repo }: { repo: string }) {
  const query = useQuery({
    queryKey: repoKey(repo, "conflicts"),
    queryFn: () => advanced.conflictsList(repo),
  });
  const [path, setPath] = useState("");
  const sides = useQuery({
    queryKey: repoKey(repo, "conflict-sides", path),
    queryFn: () => advanced.conflictSides(repo, path),
    enabled: Boolean(path),
  });
  const run = useCommand();
  const [resolution, setResolution] = useState("");

  const entries = query.data ?? [];

  return (
    <div className="management-section-content">
      <div className="management-section-header">
        <div>
          <h3>Conflict resolution</h3>
          <p className="muted">Inspect and resolve merge conflicts</p>
        </div>
        <span className={`badge warn`}>{entries.length} unresolved</span>
      </div>

      {entries.length === 0 && <EmptyState>No unresolved conflicts. This workspace becomes active when a merge, rebase or cherry-pick pauses.</EmptyState>}
      
      {path && (
        <div className="management-conflict-editor">
          <div className="management-conflict-selector">
            <label>Conflicted file
              <select value={path} onChange={(event) => setPath(event.target.value)}>
                {entries.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          </div>
          
          {sides.isLoading && <p className="muted">Reading index stages...</p>}
          {sides.data && (
            <div className="management-conflict-sides">
              {sides.data.is_binary ? (
                <p className="muted">Binary file conflict. Resolve manually.</p>
              ) : (
                <>
                  <div className="conflict-side">
                    <h5>Base</h5>
                    <pre className="conflict-content">{sides.data.base || "(empty)"}</pre>
                  </div>
                  <div className="conflict-side">
                    <h5>Ours</h5>
                    <pre className="conflict-content">{sides.data.ours || "(empty)"}</pre>
                  </div>
                  <div className="conflict-side">
                    <h5>Theirs</h5>
                    <pre className="conflict-content">{sides.data.theirs || "(empty)"}</pre>
                  </div>
                </>
              )}
            </div>
          )}

          <div className="management-card">
            <h5>Choose a complete index version</h5>
            <div className="form-row">
              <button disabled={!sides.data || sides.data.is_binary} onClick={() => void run(() => advanced.conflictTakeSide(repo, path, "base"))}>Take base</button>
              <button onClick={() => void run(() => advanced.conflictTakeSide(repo, path, "ours"))}>Take ours</button>
              <button onClick={() => void run(() => advanced.conflictTakeSide(repo, path, "theirs"))}>Take theirs</button>
            </div>
          </div>
          <div className="management-conflict-resolution">
            <h5>Working resolution</h5>
            <textarea 
              value={resolution} 
              onChange={(event) => setResolution(event.target.value)}
              placeholder="Edit the resolved file content here"
              rows={10}
            />
            <div className="form-row">
              <button onClick={() => void run(() => advanced.conflictSaveResolution(repo, path, resolution))}>Save & Stage</button>
              <button onClick={() => setResolution("")}>Clear</button>
            </div>
          </div>
        </div>
      )}

      {!path && entries.length > 0 && (
        <div className="management-card-list">
          {entries.map((item) => (
            <div className="management-card-item" key={item}>
              <div className="management-card-item-main">
                <strong>{item}</strong>
              </div>
              <div className="management-card-item-actions">
                <button onClick={() => setPath(item)}>Resolve</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
