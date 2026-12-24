import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore, type DialogKind } from "../../stores/dialogStore";
import { useBranches } from "../../hooks/useRepository";
import { EmptyState } from "../common/EmptyState";
import * as refs from "../../services/git-api/refs";

type AuthStatus = 
  | { status: "authenticated"; username: string; hostname: string }
  | { status: "not_authenticated" }
  | { status: "expired" }
  | { status: "gh_unavailable" }
  | { status: "unknown" };

type PermissionLevel = "ADMIN" | "MAINTAIN" | "WRITE" | "TRIAGE" | "READ" | "UNKNOWN";

interface GhAccount {
  username: string;
  hostname: string;
  is_active: boolean;
}

interface RemoteUrlInfo {
  hostname: string;
  owner: string;
  repo_name: string;
  is_ssh: boolean;
  full_url: string;
}

interface GhRepoInfo {
  owner: string;
  name: string;
  full_name: string;
  private: boolean;
  default_branch: string | null;
  description: string | null;
  html_url: string;
  viewer_permission: PermissionLevel;
}

interface GhCliInfo {
  installed: boolean;
  version: string | null;
  executable_path: string | null;
  accessible: boolean;
}

interface GitHubWorkspaceState {
  gh_cli: GhCliInfo;
  auth_status: AuthStatus;
  accounts: GhAccount[];
  has_remote: boolean;
  remote_urls: RemoteUrlInfo[];
  repo_info: GhRepoInfo | null;
  current_branch: string | null;
  upstream_branch: string | null;
  ahead_count: number | null;
  behind_count: number | null;
  git_user_name: string | null;
  git_user_email: string | null;
  git_config_source: string | null;
}

type Section = "overview" | "sync" | "accounts" | "repository" | "branches" | "config";

const SECTIONS: { id: Section; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "sync", label: "Sync" },
  { id: "accounts", label: "Accounts" },
  { id: "repository", label: "Repository" },
  { id: "branches", label: "Branches" },
  { id: "config", label: "Config" },
];

export function GitHubManagementPanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const show = useDialogStore((state) => state.show);
  const queryClient = useQueryClient();
  const [section, setSection] = useState<Section>("overview");
  const [message, setMessage] = useState<string | null>(null);
  const [newBranchName, setNewBranchName] = useState("");
  const [isCreatingBranch, setIsCreatingBranch] = useState(false);

  const branches = useBranches(repo);

  const workspaceState = useQuery({
    queryKey: ["github", "workspace", repo],
    queryFn: () => invoke<GitHubWorkspaceState>("gh_workspace_state", { repo: repo! }),
    enabled: Boolean(repo),
    staleTime: 10_000,
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });

  const refreshState = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["github", "workspace"] });
  }, [queryClient]);

  useEffect(() => {
    refreshState();
  }, [repo, refreshState]);

  const handleOpenTerminal = async () => {
    if (!repo) return;
    try {
      await invoke("gh_open_terminal", { repo });
    } catch (error) {
      console.error("Failed to open Terminal:", error);
      setMessage("Failed to open Terminal");
    }
  };

  const handleFetch = async () => {
    if (!repo) return;
    try {
      await invoke("fetch_remote", { repo, remote: null, prune: true, opId: `fetch-${Date.now()}` });
      setMessage("Fetch completed successfully");
      refreshState();
    } catch (error) {
      setMessage(`Fetch failed: ${error}`);
    }
  };

  const handlePull = async () => {
    if (!repo) return;
    try {
      await invoke("pull_branch", { repo, strategy: "fast_forward_only", opId: `pull-${Date.now()}` });
      setMessage("Pull completed successfully");
      refreshState();
    } catch (error) {
      setMessage(`Pull failed: ${error}`);
    }
  };

  const handlePush = async () => {
    if (!repo) return;
    try {
      await invoke("push_branch", { repo, remote: "origin", refspec: null, set_upstream: false, opId: `push-${Date.now()}` });
      setMessage("Push completed successfully");
      refreshState();
    } catch (error) {
      setMessage(`Push failed: ${error}`);
    }
  };

  const handleSync = async () => {
    if (!repo) return;
    try {
      await invoke("fetch_remote", { repo, remote: null, prune: true, opId: `fetch-${Date.now()}` });
      const refreshed = await invoke<GitHubWorkspaceState>("gh_workspace_state", { repo });
      if (refreshed.behind_count && refreshed.behind_count > 0) {
        await invoke("pull_branch", { repo, strategy: "fast_forward_only", opId: `pull-${Date.now()}` });
      }
      if (refreshed.ahead_count && refreshed.ahead_count > 0) {
        await invoke("push_branch", { repo, remote: "origin", refspec: null, set_upstream: false, opId: `push-${Date.now()}` });
      }
      setMessage("Sync completed using the local Git authentication configuration.");
      refreshState();
    } catch (error) {
      setMessage(`Sync failed: ${error}`);
    }
  };

  const handleOpenOnGitHub = () => {
    const info = workspaceState.data?.repo_info;
    if (info) {
      window.open(info.html_url, "_blank");
    }
  };

  const handleCreateBranch = async () => {
    if (!repo || !newBranchName.trim()) return;
    setIsCreatingBranch(true);
    try {
      await refs.createBranch(repo, newBranchName.trim(), null, true);
      setMessage(`Branch "${newBranchName}" created and checked out`);
      setNewBranchName("");
      void queryClient.invalidateQueries({ queryKey: ["branches", repo] });
      refreshState();
    } catch (error) {
      setMessage(`Failed to create branch: ${error}`);
    } finally {
      setIsCreatingBranch(false);
    }
  };

  const handleSwitchBranch = async (branchName: string) => {
    if (!repo) return;
    try {
      await refs.checkoutBranch(repo, branchName, false);
      setMessage(`Switched to branch "${branchName}"`);
      void queryClient.invalidateQueries({ queryKey: ["branches", repo] });
      refreshState();
    } catch (error) {
      setMessage(`Failed to switch branch: ${error}`);
    }
  };

  const handleDeleteBranch = async (branchName: string) => {
    if (!repo) return;
    try {
      await refs.deleteBranch(repo, branchName, false);
      setMessage(`Branch "${branchName}" deleted`);
      void queryClient.invalidateQueries({ queryKey: ["branches", repo] });
      refreshState();
    } catch (error) {
      setMessage(`Failed to delete branch: ${error}`);
    }
  };

  const handlePublishBranch = async (branchName: string) => {
    if (!repo) return;
    try {
      await invoke("push_branch", { repo, remote: "origin", refspec: branchName, set_upstream: true, opId: `push-${Date.now()}` });
      setMessage(`Branch "${branchName}" published to GitHub`);
      refreshState();
    } catch (error) {
      setMessage(`Failed to publish branch: ${error}`);
    }
  };

  const handleOpenBranchOnGitHub = (branchName: string) => {
    const info = workspaceState.data?.repo_info;
    if (info) {
      const url = `${info.html_url}/tree/${branchName}`;
      window.open(url, "_blank");
    }
  };

  if (!repo) {
    return <EmptyState>No repository selected</EmptyState>;
  }

  if (workspaceState.isLoading) {
    return <EmptyState>Loading GitHub workspace...</EmptyState>;
  }

  const state = workspaceState.data;
  if (!state) {
    return <EmptyState>Failed to load GitHub workspace state</EmptyState>;
  }

  const hasWritePermission = state.repo_info?.viewer_permission === "ADMIN" ||
    state.repo_info?.viewer_permission === "MAINTAIN" ||
    state.repo_info?.viewer_permission === "WRITE";

  return (
    <div className="management-panel panel">
      <div className="management-panel-header">
        <div>
          <h2>GitHub Management</h2>
          <p className="muted">Manage GitHub integration, synchronization, and repository settings</p>
        </div>
        <div className="panel-actions">
          <button onClick={handleOpenTerminal} title="Open folder in Finder">
            Open Terminal
          </button>
          <button onClick={refreshState} title="Refresh">
            Refresh
          </button>
        </div>
      </div>

      {message && (
        <div className="panel-message" role="status">
          {message}
          <button onClick={() => setMessage(null)} aria-label="Dismiss">×</button>
        </div>
      )}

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
        {section === "overview" && (
          <OverviewSection state={state} hasWritePermission={hasWritePermission} />
        )}
        {section === "sync" && (
          <SyncSection 
            state={state} 
            hasWritePermission={hasWritePermission}
            onFetch={handleFetch}
            onPull={handlePull}
            onPush={handlePush}
            onSync={handleSync}
          />
        )}
        {section === "accounts" && (
          <AccountsSection state={state} onOpenTerminal={handleOpenTerminal} />
        )}
        {section === "repository" && (
          <RepositorySection state={state} show={show} onOpenOnGitHub={handleOpenOnGitHub} />
        )}
        {section === "branches" && (
          <BranchesSection 
            branches={branches}
            state={state}
            newBranchName={newBranchName}
            isCreatingBranch={isCreatingBranch}
            setNewBranchName={setNewBranchName}
            onCreateBranch={handleCreateBranch}
            onSwitchBranch={handleSwitchBranch}
            onDeleteBranch={handleDeleteBranch}
            onPublishBranch={handlePublishBranch}
            onOpenBranchOnGitHub={handleOpenBranchOnGitHub}
          />
        )}
        {section === "config" && (
          <ConfigSection state={state} />
        )}
      </div>
    </div>
  );
}

function OverviewSection({ state, hasWritePermission }: { state: GitHubWorkspaceState; hasWritePermission: boolean }) {
  return (
    <div className="section-content">
      <div className="status-grid">
        <div className="status-card">
          <span className="status-label">GitHub CLI</span>
          <span className={`status-value ${state.gh_cli.installed ? "ok" : "error"}`}>
            {state.gh_cli.installed
              ? `v${state.gh_cli.version || "unknown"}`
              : "Not installed"}
          </span>
        </div>
        <div className="status-card">
          <span className="status-label">Authentication</span>
          <span className={`status-value ${state.auth_status.status === "authenticated" ? "ok" : "warning"}`}>
            {state.auth_status.status === "authenticated"
              ? `${state.auth_status.username}@${state.auth_status.hostname}`
              : state.auth_status.status}
          </span>
        </div>
        <div className="status-card">
          <span className="status-label">Remote</span>
          <span className={`status-value ${state.has_remote ? "ok" : "warning"}`}>
            {state.has_remote
              ? state.remote_urls.map((r) => `${r.owner}/${r.repo_name}`).join(", ")
              : "Not configured"}
          </span>
        </div>
        {state.repo_info && (
          <div className="status-card">
            <span className="status-label">GitHub CLI permission</span>
            <span className={`status-value ${hasWritePermission ? "ok" : "info"}`}>
              {state.repo_info.viewer_permission}
            </span>
          </div>
        )}
      </div>
      {state.current_branch && (
        <div className="info-row">
          <span className="info-label">Current branch:</span>
          <span className="info-value">{state.current_branch}</span>
        </div>
      )}
    </div>
  );
}

function SyncSection({ 
  state, 
  hasWritePermission,
  onFetch,
  onPull,
  onPush,
  onSync 
}: { 
  state: GitHubWorkspaceState; 
  hasWritePermission: boolean;
  onFetch: () => void;
  onPull: () => void;
  onPush: () => void;
  onSync: () => void;
}) {
  return (
    <div className="section-content">
      {state.ahead_count !== null && state.behind_count !== null ? (
        <div className="sync-status">
          <div className="sync-counts">
            <div className="sync-count">
              <span className="count-label">Ahead</span>
              <span className="count-value">{state.ahead_count}</span>
            </div>
            <div className="sync-count">
              <span className="count-label">Behind</span>
              <span className="count-value">{state.behind_count}</span>
            </div>
          </div>
          {state.upstream_branch && (
            <p className="muted">Upstream: {state.upstream_branch}</p>
          )}
        </div>
      ) : (
        <p className="muted">No upstream configured or unable to determine status</p>
      )}
      <p className="muted">Push and fetch are executed by local Git. SSH keys and the configured Git credential helper determine transport access; the CLI permission shown above describes the GitHub CLI account only.</p>
      <div className="action-grid">
        <button onClick={onFetch} disabled={!state.has_remote}>
          Fetch
        </button>
        <button onClick={onPull} disabled={!state.has_remote}>
          Pull
        </button>
        <button
          onClick={onPush}
          disabled={!state.has_remote}
          title={hasWritePermission
            ? "Push using the local Git credential helper or SSH agent"
            : "Git will independently verify remote write access using the configured credential helper or SSH key"}
        >
          Push
        </button>
        <button className="primary" onClick={onSync} disabled={!state.has_remote}>
          Sync
        </button>
      </div>
    </div>
  );
}

function AccountsSection({ state, onOpenTerminal }: { state: GitHubWorkspaceState; onOpenTerminal: () => void }) {
  return (
    <div className="section-content">
      <div className="account-list">
        {state.accounts.length > 0 ? (
          state.accounts.map((account) => (
            <div key={`${account.username}@${account.hostname}`} className="account-item">
              <span className="account-name">{account.username}@{account.hostname}</span>
              {account.is_active && <span className="badge active">Active</span>}
            </div>
          ))
        ) : (
          <p className="muted">No authenticated GitHub CLI account was detected.</p>
        )}
      </div>
      <p className="muted">Account login, switching and sign-out are managed locally by GitHub CLI. Rama does not collect a token or maintain a separate GitHub session.</p>
      <pre><code>gh auth status{"\\n"}gh auth switch{"\\n"}gh auth logout</code></pre>
      <div className="action-grid">
        <button onClick={onOpenTerminal}>Open Terminal</button>
        <button onClick={() => window.open("https://cli.github.com/", "_blank")}>Install GitHub CLI</button>
      </div>
    </div>
  );
}

function RepositorySection({ 
  state, 
  show, 
  onOpenOnGitHub 
}: { 
  state: GitHubWorkspaceState; 
  show: (kind: DialogKind) => void;
  onOpenOnGitHub: () => void;
}) {
  return (
    <div className="section-content">
      {state.repo_info ? (
        <div className="repo-details">
          <h3>{state.repo_info.full_name}</h3>
          <p className="muted">{state.repo_info.description || "No description"}</p>
          <div className="repo-meta">
            <span className="badge">{state.repo_info.private ? "Private" : "Public"}</span>
            {state.repo_info.default_branch && (
              <span className="muted">Default: {state.repo_info.default_branch}</span>
            )}
          </div>
          <div className="action-grid">
            <button onClick={onOpenOnGitHub}>
              Open on GitHub
            </button>
          </div>
        </div>
      ) : (
        <div className="empty-repo">
          <p className="muted">No GitHub repository connected</p>
          <div className="action-grid">
            <button onClick={() => show("create-repo")} className="primary">
              Create New Repository
            </button>
            <button onClick={() => show("connect-repo")}>
              Connect Existing Repository
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function BranchesSection({ 
  branches,
  state,
  newBranchName,
  isCreatingBranch,
  setNewBranchName,
  onCreateBranch,
  onSwitchBranch,
  onDeleteBranch,
  onPublishBranch,
  onOpenBranchOnGitHub
}: {
  branches: ReturnType<typeof useBranches>;
  state: GitHubWorkspaceState;
  newBranchName: string;
  isCreatingBranch: boolean;
  setNewBranchName: (value: string) => void;
  onCreateBranch: () => void;
  onSwitchBranch: (name: string) => void;
  onDeleteBranch: (name: string) => void;
  onPublishBranch: (name: string) => void;
  onOpenBranchOnGitHub: (name: string) => void;
}) {
  const localBranches = branches.data?.filter(b => !b.is_remote) ?? [];

  return (
    <div className="section-content">
      <div className="branch-create">
        <input
          type="text"
          value={newBranchName}
          onChange={(e) => setNewBranchName(e.target.value)}
          placeholder="New branch name"
          onKeyDown={(e) => e.key === "Enter" && void onCreateBranch()}
        />
        <button
          onClick={onCreateBranch}
          disabled={!newBranchName.trim() || isCreatingBranch}
        >
          {isCreatingBranch ? "Creating..." : "Create"}
        </button>
      </div>
      <div className="list">
        {localBranches.length > 0 ? (
          localBranches.map((branch) => (
            <div key={branch.name} className="list-item">
              <div className="list-item-main">
                <span className="list-item-name">{branch.name}</span>
                {branch.is_current && <span className="badge active">current</span>}
              </div>
              <div className="list-item-actions">
                {!branch.is_current && (
                  <button onClick={() => void onSwitchBranch(branch.name)} title="Switch">
                    Switch
                  </button>
                )}
                {!branch.is_current && (
                  <button onClick={() => void onDeleteBranch(branch.name)} title="Delete">
                    Delete
                  </button>
                )}
                {state.repo_info && (
                  <>
                    <button onClick={() => void onPublishBranch(branch.name)} title="Publish">
                      Publish
                    </button>
                    <button onClick={() => onOpenBranchOnGitHub(branch.name)} title="Open on GitHub">
                      Open
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        ) : (
          <p className="muted">No branches found</p>
        )}
      </div>
    </div>
  );
}

function ConfigSection({ state }: { state: GitHubWorkspaceState }) {
  return (
    <div className="section-content">
      <div className="config-list">
        <div className="config-item">
          <span className="config-label">User Name</span>
          <span className="config-value">{state.git_user_name || "Not set"}</span>
        </div>
        <div className="config-item">
          <span className="config-label">User Email</span>
          <span className="config-value">{state.git_user_email || "Not set"}</span>
        </div>
        {state.git_config_source && (
          <p className="muted">Source: {state.git_config_source}</p>
        )}
      </div>
    </div>
  );
}
