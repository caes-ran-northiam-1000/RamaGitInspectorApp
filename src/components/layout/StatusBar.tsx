import { useState, useEffect } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useBranches, useStatus } from "../../hooks/useRepository";
import { useToast } from "../common/ToastNotification";
import { fetchRemote, pullBranch, pushBranch } from "../../services/git-api/sync";
import { useCommand } from "../../hooks/useCommand";
import { useOperation } from "../../hooks/useOperation";

interface OperationProgress {
  id: string;
  label: string;
  progress: number;
  elapsed: number;
  cancelable: boolean;
}

export function StatusBar() {
  const repo = useSelectionStore((state) => state.repoPath);
  const branches = useBranches(repo);
  const status = useStatus(repo);
  const toast = useToast();
  const run = useCommand();
  const operation = useOperation();

  const [operationProgress, setOperationProgress] = useState<OperationProgress | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const currentBranch = branches.data?.find((b) => b.is_current);
  const isDirty = (status.data?.unstaged?.length ?? 0) > 0 || (status.data?.staged?.length ?? 0) > 0;
  const isOnline = navigator.onLine;

  useEffect(() => {
    let interval: NodeJS.Timeout;
    if (operationProgress) {
      interval = setInterval(() => setElapsed((prev) => prev + 1), 1000);
    }
    return () => clearInterval(interval);
  }, [operationProgress]);

  const handleFetch = async () => {
    if (!repo) return;
    setOperationProgress({ id: `fetch-${Date.now()}`, label: "Fetching", progress: 0, elapsed: 0, cancelable: true });
    try {
      await operation("Fetch", (opId) => fetchRemote(repo, null, false, opId));
      toast.success("Fetched successfully");
    } catch (error) {
      toast.error("Fetch failed", { label: "Retry", onClick: () => handleFetch() });
    } finally {
      setOperationProgress(null);
      setElapsed(0);
    }
  };

  const handlePull = async () => {
    if (!repo) return;
    setOperationProgress({ id: `pull-${Date.now()}`, label: "Pulling", progress: 0, elapsed: 0, cancelable: true });
    try {
      await operation("Pull", (opId) => pullBranch(repo, "fast_forward_only", opId));
      toast.success("Pulled successfully");
    } catch (error) {
      toast.error("Pull failed", { label: "Retry", onClick: () => handlePull() });
    } finally {
      setOperationProgress(null);
      setElapsed(0);
    }
  };

  const handlePush = async () => {
    if (!repo) return;
    setOperationProgress({ id: `push-${Date.now()}`, label: "Pushing", progress: 0, elapsed: 0, cancelable: true });
    try {
      await operation("Push", (opId) => pushBranch(repo, "origin", null, false, opId));
      toast.success("Pushed successfully");
    } catch (error) {
      toast.error("Push failed", { label: "Retry", onClick: () => handlePush() });
    } finally {
      setOperationProgress(null);
      setElapsed(0);
    }
  };

  const cancelOperation = () => {
    setOperationProgress(null);
    setElapsed(0);
    toast.warning("Operation cancelled");
  };

  if (!repo) {
    return (
      <div className="status-bar">
        <span className="status-item muted">No repository open</span>
        <span className="status-item">{isOnline ? "Online" : "Offline"}</span>
      </div>
    );
  }

  return (
    <div className="status-bar">
      {operationProgress ? (
        <div className="status-operation">
          <span className="status-operation-label">{operationProgress.label}</span>
          <div className="status-operation-progress">
            <div className="status-operation-bar">
              <div className="status-operation-fill" style={{ width: `${operationProgress.progress}%` }} />
            </div>
            <span className="status-operation-time">{elapsed}s</span>
          </div>
          {operationProgress.cancelable && (
            <button className="status-operation-cancel" onClick={cancelOperation}>
              Cancel
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="status-sync">
            <span className="status-item">
              {currentBranch ? `On branch ${currentBranch.name}` : "Detached HEAD"}
            </span>
            {currentBranch && (currentBranch.ahead > 0 || currentBranch.behind > 0) && (
              <span className="status-badge">
                {currentBranch.ahead > 0 && `↑${currentBranch.ahead}`}
                {currentBranch.behind > 0 && ` ↓${currentBranch.behind}`}
              </span>
            )}
            {isDirty && <span className="status-badge warn">Dirty</span>}
            {currentBranch?.gone && <span className="status-badge warn">Upstream gone</span>}
          </div>
          <div className="status-actions">
            <button className="status-action" onClick={handleFetch} title="Fetch all remotes">
              Fetch
            </button>
            {currentBranch?.behind > 0 && (
              <button className="status-action" onClick={handlePull} title="Pull changes">
                Pull
              </button>
            )}
            {currentBranch?.ahead > 0 && (
              <button className="status-action" onClick={handlePush} title="Push changes">
                Push
              </button>
            )}
            <span className="status-item">{isOnline ? "Online" : "Offline"}</span>
          </div>
        </>
      )}
    </div>
  );
}
