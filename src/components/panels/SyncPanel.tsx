import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { usePanelResize } from "../../hooks/usePanelResize";
import { repoKey } from "../../hooks/useRepository";
import { useStatus, useRemotes, useBranches } from "../../hooks/useRepository";
import { useOperation } from "../../hooks/useOperation";
import { useCommand } from "../../hooks/useCommand";
import { fetchRemote, pullBranch, pushBranch } from "../../services/git-api/sync";
import { baseName } from "../../utils/format";

type SyncMode = "fetch" | "pull" | "push" | null;

export function SyncPanel() {
  const repo = useSelectionStore((s) => s.repoPath);
  const syncMode = useDialogStore((s) => s.syncMode);
  const setSyncMode = useDialogStore((s) => s.setSyncMode);
  const panelOpen = useLayoutStore((s) => s.syncPanelOpen);
  const setSyncPanelOpen = useLayoutStore((s) => s.setSyncPanelOpen);
  const panelWidth = useLayoutStore((s) => s.syncPanelWidth);
  const { handleMouseDown } = usePanelResize("syncPanel");
  
  const status = useStatus(repo);
  const remotes = useRemotes(repo);
  const branches = useBranches(repo);
  const operation = useOperation();
  const command = useCommand();
  
  const [selectedRemote, setSelectedRemote] = useState("");
  const [selectedBranch, setSelectedBranch] = useState("");
  const [pullStrategy, setPullStrategy] = useState<"fast_forward_only" | "merge" | "rebase">("fast_forward_only");
  const [forcePush, setForcePush] = useState(false);
  const [setUpstream, setSetUpstream] = useState(false);

  const branch = status.data?.branch;
  const remoteName = remotes.data?.[0]?.name ?? "origin";
  const hasUpstream = Boolean(branch?.upstream);

  if (!syncMode || !panelOpen) return null;

  const localBranches = branches.data?.filter((b) => !b.is_remote) ?? [];
  const remoteBranches = branches.data?.filter((b) => b.is_remote) ?? [];

  const handleFetch = async () => {
    const targetRemote = selectedRemote || remoteName;
    await operation(`Fetch ${targetRemote}`, (opId) => fetchRemote(repo, targetRemote, true, opId));
  };

  const handlePull = async () => {
    await operation("Pull", (opId) => pullBranch(repo, pullStrategy, opId));
  };

  const handlePush = async () => {
    const targetRemote = selectedRemote || remoteName;
    const targetBranch = selectedBranch || branch?.head;
    await operation(`Push to ${targetRemote}`, (opId) =>
      pushBranch(repo, targetRemote, targetBranch, !hasUpstream || setUpstream, forcePush ? "force" : null, opId)
    );
  };

  const handleClose = () => {
    setSyncPanelOpen(false);
    setSyncMode(null);
  };

  return (
    <aside 
      className={`sync-panel ${panelOpen ? "open" : ""}`} 
      aria-label="Sync operations"
      style={{ width: panelWidth }}
    >
      <div className="sync-panel-header">
        <h2 className="section-title">
          {syncMode === "fetch" && "Fetch"}
          {syncMode === "pull" && "Pull"}
          {syncMode === "push" && "Push"}
        </h2>
        <button className="icon-button" onClick={handleClose} aria-label="Close panel">✕</button>
      </div>
      <div className="sync-panel-resize-handle" onMouseDown={handleMouseDown} aria-label="Resize panel" />
      <div className="sync-panel-content">
        {syncMode === "fetch" && (
          <FetchContent
            repo={repo}
            remotes={remotes.data ?? []}
            selectedRemote={selectedRemote}
            setSelectedRemote={setSelectedRemote}
            onFetch={handleFetch}
            operation={operation}
          />
        )}
        {syncMode === "pull" && (
          <PullContent
            repo={repo}
            branch={branch}
            remoteName={remoteName}
            hasUpstream={hasUpstream}
            pullStrategy={pullStrategy}
            setPullStrategy={setPullStrategy}
            onPull={handlePull}
            operation={operation}
          />
        )}
        {syncMode === "push" && (
          <PushContent
            repo={repo}
            branch={branch}
            remotes={remotes.data ?? []}
            localBranches={localBranches}
            remoteBranches={remoteBranches}
            selectedRemote={selectedRemote}
            setSelectedRemote={setSelectedRemote}
            selectedBranch={selectedBranch}
            setSelectedBranch={setSelectedBranch}
            hasUpstream={hasUpstream}
            forcePush={forcePush}
            setForcePush={setForcePush}
            setUpstream={setUpstream}
            onPush={handlePush}
            operation={operation}
          />
        )}
      </div>
    </aside>
  );
}

function FetchContent({ 
  repo, 
  remotes, 
  selectedRemote, 
  setSelectedRemote, 
  onFetch, 
  operation 
}: any) {
  const [fetchAll, setFetchAll] = useState(true);

  return (
    <div className="sync-section">
      <div className="sync-section-title">Remote Selection</div>
      <div className="sync-item-group">
        {remotes.length === 0 && (
          <div className="sync-empty-state">No remotes configured</div>
        )}
        {remotes.map((r: any) => (
          <label key={r.name} className="sync-radio-item">
            <input
              type="radio"
              name="remote"
              value={r.name}
              checked={selectedRemote === r.name}
              onChange={(e) => setSelectedRemote(e.target.value)}
            />
            <div className="sync-radio-content">
              <div className="sync-radio-label">{r.name}</div>
              <div className="sync-radio-sub">{baseName(r.fetch_url)}</div>
            </div>
          </label>
        ))}
      </div>

      <div className="sync-section-title">Fetch Options</div>
      <div className="sync-item-group">
        <label className="sync-checkbox-item">
          <input
            type="checkbox"
            checked={fetchAll}
            onChange={(e) => setFetchAll(e.target.value === "true")}
          />
          <span>Fetch all remotes</span>
        </label>
        <label className="sync-checkbox-item">
          <input type="checkbox" defaultChecked />
          <span>Fetch all branches (prune deleted)</span>
        </label>
        <label className="sync-checkbox-item">
          <input type="checkbox" defaultChecked />
          <span>Fetch tags</span>
        </label>
      </div>

      <div className="sync-section-title">Current Status</div>
      <div className="sync-info-card">
        <div className="sync-info-row">
          <span className="sync-info-label">Available remotes</span>
          <span className="sync-info-value">{remotes.length}</span>
        </div>
        <div className="sync-info-row">
          <span className="sync-info-label">Last fetch</span>
          <span className="sync-info-value">Never</span>
        </div>
      </div>

      <button
        className="sync-primary-button"
        onClick={onFetch}
        disabled={remotes.length === 0}
      >
        Fetch Now
      </button>
    </div>
  );
}

function PullContent({ 
  repo, 
  branch, 
  remoteName, 
  hasUpstream, 
  pullStrategy, 
  setPullStrategy, 
  onPull, 
  operation 
}: any) {
  return (
    <div className="sync-section">
      <div className="sync-section-title">Current Branch</div>
      <div className="sync-info-card">
        <div className="sync-info-row">
          <span className="sync-info-label">Branch</span>
          <span className="sync-info-value">{branch?.head || "No branch"}</span>
        </div>
        <div className="sync-info-row">
          <span className="sync-info-label">Upstream</span>
          <span className="sync-info-value">{hasUpstream ? branch?.upstream : "Not set"}</span>
        </div>
        <div className="sync-info-row">
          <span className="sync-info-label">Remote</span>
          <span className="sync-info-value">{remoteName}</span>
        </div>
        <div className="sync-info-row">
          <span className="sync-info-label">Ahead</span>
          <span className="sync-info-value">{branch?.ahead ?? 0} commits</span>
        </div>
        <div className="sync-info-row">
          <span className="sync-info-label">Behind</span>
          <span className="sync-info-value">{branch?.behind ?? 0} commits</span>
        </div>
      </div>

      <div className="sync-section-title">Pull Strategy</div>
      <div className="sync-item-group">
        <label className="sync-radio-item">
          <input
            type="radio"
            name="strategy"
            value="fast_forward_only"
            checked={pullStrategy === "fast_forward_only"}
            onChange={() => setPullStrategy("fast_forward_only")}
          />
          <div className="sync-radio-content">
            <div className="sync-radio-label">Fast-forward only</div>
            <div className="sync-radio-sub">Only pulls if remote can be fast-forwarded. Safest option.</div>
          </div>
        </label>
        <label className="sync-radio-item">
          <input
            type="radio"
            name="strategy"
            value="merge"
            checked={pullStrategy === "merge"}
            onChange={() => setPullStrategy("merge")}
          />
          <div className="sync-radio-content">
            <div className="sync-radio-label">Merge</div>
            <div className="sync-radio-sub">Creates a merge commit. Preserves all history.</div>
          </div>
        </label>
        <label className="sync-radio-item">
          <input
            type="radio"
            name="strategy"
            value="rebase"
            checked={pullStrategy === "rebase"}
            onChange={() => setPullStrategy("rebase")}
          />
          <div className="sync-radio-content">
            <div className="sync-radio-label">Rebase</div>
            <div className="sync-radio-sub">Replays commits on top of remote. Creates linear history.</div>
          </div>
        </label>
      </div>

      {!hasUpstream && (
        <div className="sync-warning-card">
          <span className="sync-warning-icon">⚠</span>
          <div className="sync-warning-content">
            <div className="sync-warning-title">No upstream configured</div>
            <div className="sync-warning-text">Set upstream branch to enable pull operations.</div>
          </div>
        </div>
      )}

      <button
        className="sync-primary-button"
        onClick={onPull}
        disabled={!hasUpstream}
      >
        Pull Now
      </button>
    </div>
  );
}

function PushContent({ 
  repo, 
  branch, 
  remotes, 
  localBranches, 
  remoteBranches, 
  selectedRemote, 
  setSelectedRemote, 
  selectedBranch, 
  setSelectedBranch, 
  hasUpstream, 
  forcePush, 
  setForcePush, 
  setUpstream, 
  onPush, 
  operation 
}: any) {
  return (
    <div className="sync-section">
      <div className="sync-section-title">Current Branch</div>
      <div className="sync-info-card">
        <div className="sync-info-row">
          <span className="sync-info-label">Branch</span>
          <span className="sync-info-value">{branch?.head || "No branch"}</span>
        </div>
        <div className="sync-info-row">
          <span className="sync-info-label">Upstream</span>
          <span className="sync-info-value">{hasUpstream ? branch?.upstream : "Not set"}</span>
        </div>
        <div className="sync-info-row">
          <span className="sync-info-label">Ahead</span>
          <span className="sync-info-value">{branch?.ahead ?? 0} commits</span>
        </div>
      </div>

      <div className="sync-section-title">Push Destination</div>
      <div className="sync-item-group">
        <div className="sync-select-label">Remote</div>
        <select
          className="sync-select"
          value={selectedRemote}
          onChange={(e) => setSelectedRemote(e.target.value)}
        >
          {remotes.map((r: any) => (
            <option key={r.name} value={r.name}>{r.name}</option>
          ))}
        </select>
        
        <div className="sync-select-label">Branch</div>
        <select
          className="sync-select"
          value={selectedBranch}
          onChange={(e) => setSelectedBranch(e.target.value)}
        >
          <option value="">Current branch ({branch?.head})</option>
          {localBranches.map((b: any) => (
            <option key={b.name} value={b.name}>{b.name}</option>
          ))}
        </select>
      </div>

      <div className="sync-section-title">Push Options</div>
      <div className="sync-item-group">
        <label className="sync-checkbox-item">
          <input
            type="checkbox"
            checked={setUpstream}
            onChange={(e) => setSetUpstream(e.target.checked)}
            disabled={hasUpstream}
          />
          <span>Set upstream branch</span>
          <span className="sync-checkbox-hint">Required for first push</span>
        </label>
        <label className="sync-checkbox-item danger">
          <input
            type="checkbox"
            checked={forcePush}
            onChange={(e) => setForcePush(e.target.checked)}
          />
          <span>Force push</span>
          <span className="sync-checkbox-hint">Overwrites remote history. Use with caution.</span>
        </label>
      </div>

      {forcePush && (
        <div className="sync-warning-card">
          <span className="sync-warning-icon">⚠</span>
          <div className="sync-warning-content">
            <div className="sync-warning-title">Force push is dangerous</div>
            <div className="sync-warning-text">This will overwrite remote history and may cause data loss for collaborators.</div>
          </div>
        </div>
      )}

      <button
        className="sync-primary-button"
        onClick={onPush}
        disabled={!branch?.head}
      >
        Push Now
      </button>
    </div>
  );
}
