import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { repoKey } from "../../hooks/useRepository";
import { repositoryHealth } from "../../services/git-api/health";
import { EmptyState } from "../common/EmptyState";
import type { FindingSeverity } from "../../types/health";

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GiB`;
}

const severityLabel: Record<FindingSeverity, string> = {
  critical: "Critical",
  warning: "Warning",
  info: "Info",
};

export function HealthPanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const health = useQuery({
    queryKey: repoKey(repo ?? "", "health"),
    queryFn: () => repositoryHealth(repo!),
    enabled: Boolean(repo),
    staleTime: 15_000,
  });
  const findings = health.data?.findings ?? [];
  const critical = findings.filter((item) => item.severity === "critical").length;
  const warnings = findings.filter((item) => item.severity === "warning").length;

  if (!repo) return null;
  
  return (
    <div className="health-panel-content">
      <div className="health-panel-header">
        <div>
          <h3>Repository Health & Security</h3>
          <p className="muted">Local inspection of Git state, repository shape, and credential exposure signals</p>
        </div>
        <button onClick={() => void health.refetch()} disabled={health.isFetching}>
          {health.isFetching ? "Scanning..." : "Scan Again"}
        </button>
      </div>

      {health.isLoading && <EmptyState>Inspecting this repository...</EmptyState>}
      {health.error && <EmptyState>The health scan could not complete. Check repository access and retry.</EmptyState>}

      {health.data && (
        <>
          <div className="health-stats-section">
            <h4 className="health-section-title">Repository Overview</h4>
            <div className="health-summary-grid">
              <div className="health-summary-card">
                <span className="health-summary-label">Current branch</span>
                <strong className="mono">{health.data.branch ?? "Detached / unborn"}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Total commits</span>
                <strong>{health.data.commit_count.toLocaleString()}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Branches</span>
                <strong>{health.data.local_branches} local / {health.data.remote_branches} remote</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Tracked files</span>
                <strong>{health.data.tracked_files.toLocaleString()}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Object store size</span>
                <strong>{formatBytes(health.data.object_store_bytes)}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Repository type</span>
                <strong>{health.data.shallow ? "Shallow clone" : "Full history"}</strong>
              </div>
            </div>
          </div>

          <div className="health-stats-section">
            <h4 className="health-section-title">Working Directory Status</h4>
            <div className="health-summary-grid">
              <div className="health-summary-card">
                <span className="health-summary-label">Staged files</span>
                <strong>{health.data.staged_files}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Unstaged files</span>
                <strong>{health.data.unstaged_files}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Untracked files</span>
                <strong>{health.data.untracked_files}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Conflicted files</span>
                <strong>{health.data.conflicted_files}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Remotes</span>
                <strong>{health.data.remote_count}</strong>
              </div>
              <div className="health-summary-card">
                <span className="health-summary-label">Tags</span>
                <strong>{health.data.tag_count}</strong>
              </div>
            </div>
          </div>

          <div className="health-findings-section">
            <div className="health-findings-header">
              <div>
                <h4 className="health-section-title">Security Findings</h4>
                <p className="muted">The scan never returns credential values. It reports file paths, categories and remediation guidance only.</p>
              </div>
              <div className="health-findings-badges">
                {critical > 0 && <span className="badge danger">{critical} critical</span>}
                {warnings > 0 && <span className="badge warn">{warnings} warnings</span>}
                {critical === 0 && warnings === 0 && <span className="badge ok">No issues</span>}
              </div>
            </div>

            {health.data.scan_incomplete && (
              <div className="health-warning-card">
                <span className="health-warning-icon">Warning</span>
                <div>
                  <strong>Scan incomplete</strong>
                  <p className="muted">The scan reached a safety limit or skipped files it could not inspect. A clean result is not a guarantee; review the remaining files separately.</p>
                </div>
              </div>
            )}

            {findings.length === 0 && <EmptyState>No findings from the checks performed.</EmptyState>}

            <div className="health-findings-list">
              {findings.map((item, index) => (
                <div className={`health-finding-card severity-${item.severity}`} key={`${item.code}-${item.path ?? ""}-${index}`}>
                  <div className="health-finding-header">
                    <strong>{item.title}</strong>
                    <span className={`badge badge-${item.severity === "critical" ? "danger" : item.severity === "warning" ? "warn" : ""}`}>
                      {severityLabel[item.severity]}
                    </span>
                  </div>
                  {item.path && <code className="health-finding-path">{item.path}</code>}
                  <p className="health-finding-detail">{item.detail}</p>
                  <p className="health-finding-recommendation">
                    <strong>Recommended action:</strong> {item.recommendation}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="health-disclaimer">
            <strong>Note:</strong> This is a local heuristic review, not a full secret-scanning service, malware scan, dependency audit or proof that repository history is safe. Rotate exposed credentials even after removing them from the current tree.
          </div>
        </>
      )}
    </div>
  );
}
