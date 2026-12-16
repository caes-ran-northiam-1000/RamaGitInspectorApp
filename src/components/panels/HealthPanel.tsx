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
    <section className="management-section health-workspace">
      <div className="management-section-heading">
        <div><h3>Repository health and security</h3><p className="muted">A bounded local inspection of Git state, repository shape and high-confidence credential exposure signals.</p></div>
        <button onClick={() => void health.refetch()} disabled={health.isFetching}> {health.isFetching ? "Scanning…" : "Run scan again"}</button>
      </div>
      {health.isLoading && <EmptyState>Inspecting this repository…</EmptyState>}
      {health.error && <EmptyState>The health scan could not complete. Check repository access and retry.</EmptyState>}
      {health.data && <>
        <div className="health-summary-grid">
          <div><span className="muted">Current branch</span><strong className="mono">{health.data.branch ?? "Detached / unborn"}</strong></div>
          <div><span className="muted">Commits</span><strong>{health.data.commit_count.toLocaleString()}</strong></div>
          <div><span className="muted">Local / remote branches</span><strong>{health.data.local_branches} / {health.data.remote_branches}</strong></div>
          <div><span className="muted">Tracked files</span><strong>{health.data.tracked_files.toLocaleString()}</strong></div>
          <div><span className="muted">Remotes / tags</span><strong>{health.data.remote_count} / {health.data.tag_count}</strong></div>
          <div><span className="muted">Object store</span><strong>{formatBytes(health.data.object_store_bytes)}</strong></div>
        </div>
        <div className="health-summary-grid">
          <div><span className="muted">Staged</span><strong>{health.data.staged_files}</strong></div>
          <div><span className="muted">Unstaged</span><strong>{health.data.unstaged_files}</strong></div>
          <div><span className="muted">Untracked</span><strong>{health.data.untracked_files}</strong></div>
          <div><span className="muted">Conflicts</span><strong>{health.data.conflicted_files}</strong></div>
          <div><span className="muted">Repository</span><strong>{health.data.shallow ? "Shallow clone" : "Full history"}</strong></div>
          <div><span className="muted">Findings</span><strong>{findings.length}</strong></div>
        </div>
        <div className="health-result-heading">
          <div><h4>Security findings</h4><p className="muted">The scan never returns credential values. It reports file paths, categories and remediation guidance only.</p></div>
          <div className="row">
            {critical > 0 && <span className="badge danger">{critical} critical</span>}
            {warnings > 0 && <span className="badge warn">{warnings} warnings</span>}
            {critical === 0 && warnings === 0 && <span className="badge ok">No high-confidence issues</span>}
          </div>
        </div>
        {health.data.scan_incomplete && <div className="management-callout">The scan reached a safety limit or skipped files it could not inspect. A clean result is not a guarantee; review the remaining files separately.</div>}
        {findings.length === 0 && <EmptyState>No findings from the checks performed.</EmptyState>}
        <div className="health-findings">
          {findings.map((item, index) => (
            <article className={`health-finding severity-${item.severity}`} key={`${item.code}-${item.path ?? ""}-${index}`}>
              <div className="health-finding-head">
                <strong>{item.title}</strong>
                <span className={item.severity === "critical" ? "badge danger" : item.severity === "warning" ? "badge warn" : "badge"}>{severityLabel[item.severity]}</span>
              </div>
              {item.path && <code className="health-finding-path">{item.path}</code>}
              <p>{item.detail}</p>
              <p className="health-recommendation"><strong>Recommended action:</strong> {item.recommendation}</p>
            </article>
          ))}
        </div>
        <p className="muted health-disclaimer">This is a local heuristic review, not a full secret-scanning service, malware scan, dependency audit or proof that repository history is safe. Rotate exposed credentials even after removing them from the current tree.</p>
      </>}
    </section>
  );
}
