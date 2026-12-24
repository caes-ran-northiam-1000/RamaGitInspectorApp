import { useState } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { usePanelResize } from "../../hooks/usePanelResize";
import { useStatus, useRemotes, useBranches } from "../../hooks/useRepository";
import { useOperation } from "../../hooks/useOperation";
import { fetchRemote, pullBranch, pushBranch } from "../../services/git-api/sync";
import { baseName } from "../../utils/format";

export function SyncPanel() {
  const repo = useSelectionStore((s) => s.repoPath);
  const syncMode = useDialogStore((s) => s.syncMode);
  const setSyncMode = useDialogStore((s) => s.setSyncMode);
  const show = useDialogStore((s) => s.show);
  const panelOpen = useLayoutStore((s) => s.syncPanelOpen);
  const setSyncPanelOpen = useLayoutStore((s) => s.setSyncPanelOpen);
  const panelWidth = useLayoutStore((s) => s.syncPanelWidth);
  const { handleMouseDown } = usePanelResize("syncPanel");
  
  const status = useStatus(repo);
  const remotes = useRemotes(repo);
  const branches = useBranches(repo);
  const operation = useOperation();
  
  const [selectedRemote, setSelectedRemote] = useState("");
  const [selectedBranch, setSelectedBranch] = useState("");
  const [pullStrategy, setPullStrategy] = useState<"fast_forward_only" | "merge" | "rebase">("fast_forward_only");

  const branch = status.data?.branch;
  const remoteName = remotes.data?.[0]?.name ?? "origin";
  const hasUpstream = Boolean(branch?.upstream);

  if (!repo || !syncMode || !panelOpen) return null;

  const localBranches = branches.data?.filter((b) => !b.is_remote) ?? [];

  const handleFetch = async (fetchAll: boolean, prune: boolean) => {
    const targetRemote = fetchAll ? null : (selectedRemote || remoteName);
    await operation("Fetch " + (targetRemote ?? "all remotes"), (opId) => fetchRemote(repo, targetRemote, prune, opId));
  };

  const handlePull = async () => {
    await operation("Pull", (opId) => pullBranch(repo, pullStrategy, opId));
  };

  const handlePush = async () => {
    const targetRemote = selectedRemote || remoteName;
    const targetBranch = selectedBranch || branch?.head || null;
    const targetHasUpstream = Boolean(localBranches.find((item) => item.name === targetBranch)?.upstream);
    await operation(`Push to ${targetRemote}`, (opId) =>
      pushBranch(repo, targetRemote, targetBranch, !targetHasUpstream, opId)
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
            remotes={remotes.data ?? []}
            selectedRemote={selectedRemote}
            setSelectedRemote={setSelectedRemote}
            onFetch={handleFetch}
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
            selectedRemote={selectedRemote}
            setSelectedRemote={setSelectedRemote}
            selectedBranch={selectedBranch}
            setSelectedBranch={setSelectedBranch}
            hasUpstream={Boolean(localBranches.find((item) => item.name === (selectedBranch || branch?.head))?.upstream)}
            onPush={handlePush}
            onForcePush={() => show("force-push")}
          />
        )}
      </div>
    </aside>
  );
}

function FetchContent({ remotes, selectedRemote, setSelectedRemote, onFetch }: any) {
  const [fetchAll, setFetchAll] = useState(true);
  const [prune, setPrune] = useState(true);
  return (
    <div className="sync-section">
      <div className="sync-section-title">Remote selection</div>
      <div className="sync-item-group">
        {remotes.length === 0 && <div className="sync-empty-state">No remotes configured.</div>}
        {remotes.map((remote: any) => (
          <label key={remote.name} className="sync-radio-item">
            <input type="radio" name="remote" value={remote.name} checked={(selectedRemote || remotes[0]?.name) === remote.name} disabled={fetchAll} onChange={(event) => setSelectedRemote(event.target.value)} />
            <div className="sync-radio-content"><div className="sync-radio-label">{remote.name}</div><div className="sync-radio-sub">{baseName(remote.fetch_url)}</div></div>
          </label>
        ))}
      </div>
      <div className="sync-section-title">Fetch options</div>
      <div className="sync-item-group">
        <label className="sync-checkbox-item"><input type="checkbox" checked={fetchAll} onChange={(event) => setFetchAll(event.target.checked)} /><span>Fetch every configured remote</span></label>
        <label className="sync-checkbox-item"><input type="checkbox" checked={prune} onChange={(event) => setPrune(event.target.checked)} /><span>Prune deleted remote-tracking branches</span></label>
      </div>
      <p className="muted small">Git fetch follows each remote’s configured refspecs and standard tag behavior.</p>
      <div className="sync-info-card">
        <div className="sync-info-row"><span className="sync-info-label">Configured remotes</span><span className="sync-info-value">{remotes.length}</span></div>
        <div className="sync-info-row"><span className="sync-info-label">Target</span><span className="sync-info-value">{fetchAll ? "All remotes" : selectedRemote || remotes[0]?.name || "None"}</span></div>
      </div>
      <button className="sync-primary-button" onClick={() => onFetch(fetchAll, prune)} disabled={remotes.length === 0}>Fetch now</button>
    </div>
  );
}

function PullContent({ 
  branch, 
  remoteName, 
  hasUpstream, 
  pullStrategy, 
  setPullStrategy, 
  onPull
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

function PushContent({ branch, remotes, localBranches, selectedRemote, setSelectedRemote, selectedBranch, setSelectedBranch, hasUpstream, onPush, onForcePush }: any) {
  return (
    <div className="sync-section">
      <div className="sync-section-title">Current branch</div>
      <div className="sync-info-card">
        <div className="sync-info-row"><span className="sync-info-label">Branch</span><span className="sync-info-value">{branch?.head || "No branch"}</span></div>
        <div className="sync-info-row"><span className="sync-info-label">Upstream</span><span className="sync-info-value">{hasUpstream ? branch?.upstream : "Not set"}</span></div>
        <div className="sync-info-row"><span className="sync-info-label">Ahead</span><span className="sync-info-value">{branch?.ahead ?? 0} commits</span></div>
      </div>
      <div className="sync-section-title">Push destination</div>
      <div className="sync-item-group">
        <label className="form-field"><span>Remote</span><select className="sync-select" value={selectedRemote || remotes[0]?.name || ""} onChange={(event) => setSelectedRemote(event.target.value)}>{remotes.map((remote: any) => <option key={remote.name} value={remote.name}>{remote.name}</option>)}</select></label>
        <label className="form-field"><span>Branch</span><select className="sync-select" value={selectedBranch} onChange={(event) => setSelectedBranch(event.target.value)}><option value="">Current branch ({branch?.head})</option>{localBranches.map((item: any) => <option key={item.name} value={item.name}>{item.name}</option>)}</select></label>
      </div>
      {!hasUpstream && <div className="sync-warning-card"><div className="sync-warning-content"><div className="sync-warning-title">First push</div><div className="sync-warning-text">Rama configures an upstream as part of the first push.</div></div></div>}
      <button className="sync-primary-button" onClick={onPush} disabled={!branch?.head || remotes.length === 0}>Push now</button>
      <button className="sync-force-push-button" onClick={onForcePush} disabled={!branch?.head || remotes.length === 0 || Boolean(selectedBranch)}>Force push checked-out branch with lease…</button>
      {selectedBranch && <p className="muted small">Force push targets the currently checked-out branch. Clear the alternate push target or check out that branch before using the lease workflow.</p>}
      <p className="muted small">Force push uses the protected lease workflow, which backs up the remote tip and requires confirmation.</p>
    </div>
  );
}
