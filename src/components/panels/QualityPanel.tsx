
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { repoKey } from "../../hooks/useRepository";
import { repositoryQuality } from "../../services/git-api/health";
import { EmptyState } from "../common/EmptyState";

export function QualityPanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const query = useQuery({
    queryKey: repoKey(repo ?? "", "quality-audit"),
    queryFn: () => repositoryQuality(repo!),
    enabled: Boolean(repo),
    staleTime: 30_000,
  });
  if (!repo) return <EmptyState>Open a repository to run its quality audit.</EmptyState>;
  if (query.isLoading) return <EmptyState>Inspecting repository quality and supply-chain configuration…</EmptyState>;
  if (query.isError) return <EmptyState>Could not complete the repository quality audit. Check repository permissions and retry.</EmptyState>;
  const report = query.data;
  if (!report) return null;
  const counts = {
    warning: report.findings.filter((item) => item.severity === "warning").length,
    info: report.findings.filter((item) => item.severity === "info").length,
    critical: report.findings.filter((item) => item.severity === "critical").length,
  };
  return (
    <div className="health-panel panel">
      <div className="health-panel-header"><div><h3>Repository Quality Audit</h3><p className="muted">Local checks for project hygiene, dependency reproducibility and workflow hardening.</p></div><button onClick={() => void query.refetch()}>Run again</button></div>
      <div className="management-info-grid">
        <div><span className="muted">Quality score</span><strong>{report.score}/100</strong></div>
        <div><span className="muted">Dependency manifests</span><strong>{report.manifest_count}</strong></div>
        <div><span className="muted">Lockfiles detected</span><strong>{report.lockfile_count}</strong></div>
        <div><span className="muted">CI workflows checked</span><strong>{report.workflow_count}</strong></div>
      </div>
      <div className="health-findings-summary">
        <span className="badge warn">{counts.warning} warnings</span>
        <span className="badge">{counts.info} recommendations</span>
        {counts.critical > 0 && <span className="badge danger">{counts.critical} critical</span>}
      </div>
      {report.findings.length === 0 ? <EmptyState>No findings from the current local quality checks.</EmptyState> : (
        <div className="health-findings-list">
          {report.findings.map((item) => (
            <article className="health-finding" key={item.code}>
              <div className="health-finding-header"><span className={item.severity === "warning" ? "badge warn" : item.severity === "critical" ? "badge danger" : "badge"}>{item.severity}</span><strong>{item.title}</strong></div>
              {item.path && <code className="mono">{item.path}</code>}
              <p>{item.detail}</p><p className="muted"><strong>Recommendation:</strong> {item.recommendation}</p>
            </article>
          ))}
        </div>
      )}
      <p className="muted small">This local audit checks common repository and workflow configuration signals. It is not a complete vulnerability database, license legal opinion or historical secret scanner.</p>
    </div>
  );
}
