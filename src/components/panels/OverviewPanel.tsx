import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { useStatus, useBranches, useRemotes, useStashes, useLog, repoKey } from "../../hooks/useRepository";
import { repositoryHealth, repositoryQuality } from "../../services/git-api/health";
import { worktreeTasksList } from "../../services/git-api/advanced";
import { relativeTime } from "../../utils/format";
import { EmptyState } from "../common/EmptyState";

function Metric({ label, value, detail, tone }: { label: string; value: string | number; detail: string; tone?: "good" | "warn" | "danger" }) {
  return (
    <article className="overview-metric">
      <span className="overview-metric-label">{label}</span>
      <strong className={tone ? "tone-" + tone : ""}>{value}</strong>
      <span className="overview-metric-detail">{detail}</span>
    </article>
  );
}

export function OverviewPanel() {
  const repo = useSelectionStore((s) => s.repoPath);
  const setMode = useLayoutStore((s) => s.setMode);
  const status = useStatus(repo);
  const branches = useBranches(repo);
  const remotes = useRemotes(repo);
  const stashes = useStashes(repo);
  const commits = useLog(repo, 6);
  const health = useQuery({ queryKey: repoKey(repo ?? "", "health"), queryFn: () => repositoryHealth(repo!), enabled: Boolean(repo), staleTime: 60000 });
  const quality = useQuery({ queryKey: repoKey(repo ?? "", "quality"), queryFn: () => repositoryQuality(repo!), enabled: Boolean(repo), staleTime: 60000 });
  const tasks = useQuery({ queryKey: repoKey(repo ?? "", "worktree-tasks"), queryFn: () => worktreeTasksList(repo!), enabled: Boolean(repo), staleTime: 30000 });

  if (!repo) return <EmptyState>Open a repository to see its overview.</EmptyState>;

  const snapshot = status.data;
  const current = branches.data?.find((item) => item.is_current);
  const changed = (snapshot?.staged.length ?? 0) + (snapshot?.unstaged.length ?? 0) + (snapshot?.untracked.length ?? 0);
  const conflicts = snapshot?.conflicted.length ?? 0;
  const activeTasks = (tasks.data ?? []).filter((item) => item.status !== "done");
  const findings = health.data?.findings ?? [];
  const critical = findings.filter((item) => item.severity === "critical").length;
  const warnings = findings.filter((item) => item.severity === "warning").length;
  const hasOperation = snapshot?.in_progress && Object.values(snapshot.in_progress).some(Boolean);

  return (
    <section className="overview-panel panel">
      <header className="workspace-page-header overview-header">
        <div>
          <span className="eyebrow">REPOSITORY WORKSPACE</span>
          <h1>Overview</h1>
          <p>A clear picture of your repository, development activity and what needs attention.</p>
        </div>
        <div className="workspace-page-actions">
          <button type="button" onClick={() => setMode("working")}>Review changes ↗</button>
          <button type="button" className="primary" onClick={() => setMode("manage")}>Manage repository</button>
        </div>
      </header>

      <section className="overview-repository-card">
        <div className="overview-repository-identity">
          <div className="overview-repository-symbol">⌘</div>
          <div className="overview-repository-name">
            <strong>{repo.split(/[\\/]/).filter(Boolean).at(-1) ?? repo}</strong>
            <span title={repo}>{repo}</span>
          </div>
          <span className={snapshot?.clean ? "state-pill state-clean" : "state-pill state-modified"}>
            {snapshot?.clean ? "Clean working tree" : changed + " changed entries"}
          </span>
        </div>
        <div className="overview-branch-line">
          <span className="overview-branch-name"><span aria-hidden="true">⑂</span>{current?.name ?? snapshot?.branch.head ?? "Detached HEAD"}</span>
          {current?.upstream && <span className="overview-upstream">tracks {current.upstream}</span>}
          <span className="overview-divergence">
            <span className="tone-good">↑ {current?.ahead ?? snapshot?.branch.ahead ?? 0}</span>
            <span className="tone-warn">↓ {current?.behind ?? snapshot?.branch.behind ?? 0}</span>
          </span>
          {hasOperation && <span className="state-pill state-modified">Git operation in progress</span>}
        </div>
      </section>

      <div className="overview-section-heading">
        <div><span className="eyebrow">AT A GLANCE</span><h2>Repository status</h2></div>
        <span className="overview-subtle">Live local repository data</span>
      </div>
      <div className="overview-metrics-grid">
        <Metric label="Working changes" value={changed} detail={(snapshot?.staged.length ?? 0) + " staged · " + (snapshot?.unstaged.length ?? 0) + " unstaged"} tone={changed ? "warn" : "good"} />
        <Metric label="Conflicts" value={conflicts} detail="Files requiring resolution" tone={conflicts ? "danger" : "good"} />
        <Metric label="Branches" value={branches.data?.length ?? "—"} detail={(branches.data?.filter((item) => !item.is_remote).length ?? 0) + " local · " + (branches.data?.filter((item) => item.is_remote).length ?? 0) + " remote"} />
        <Metric label="Saved stashes" value={stashes.data?.length ?? "—"} detail="Recoverable work in progress" />
      </div>

      <div className="overview-content-grid">
        <section className="overview-card overview-activity-card">
          <div className="overview-card-heading">
            <div><span className="eyebrow">HISTORY</span><h2>Recent commits</h2></div>
            <button type="button" className="text-action" onClick={() => setMode("history")}>View history ↗</button>
          </div>
          {commits.isLoading && <p className="muted">Loading recent commits…</p>}
          {commits.isError && <p className="muted">Commit history is temporarily unavailable.</p>}
          {!commits.isLoading && commits.data?.length === 0 && <EmptyState>No commits yet. Create your first commit from Changes.</EmptyState>}
          <div className="overview-commit-list">
            {(commits.data ?? []).map((commit) => (
              <div className="overview-commit-row" key={commit.sha}>
                <span className="overview-commit-dot" aria-hidden="true" />
                <div className="overview-commit-copy">
                  <strong>{commit.subject}</strong>
                  <span>{commit.author_name} · {relativeTime(commit.author_unix)}</span>
                </div>
                <code>{commit.short_sha}</code>
              </div>
            ))}
          </div>
        </section>

        <section className="overview-card overview-health-card">
          <div className="overview-card-heading">
            <div><span className="eyebrow">REPOSITORY INTELLIGENCE</span><h2>Health & quality</h2></div>
            <button type="button" className="text-action" onClick={() => setMode("inspect")}>Inspect ↗</button>
          </div>
          <div className="overview-health-score">
            <div><span>Quality score</span><strong>{quality.data ? quality.data.score + "/100" : "—"}</strong></div>
            <span className="overview-subtle">{quality.data ? quality.data.findings.length + " findings" : quality.isLoading ? "Scanning…" : "Not available"}</span>
          </div>
          <div className="overview-finding-summary">
            <span><i className="finding-dot critical" /> {critical} critical</span>
            <span><i className="finding-dot warning" /> {warnings} warnings</span>
            <span><i className="finding-dot info" /> {findings.filter((item) => item.severity === "info").length} info</span>
          </div>
          {health.data?.scan_incomplete && <p className="overview-inline-note">The health scan was bounded and may not have inspected every file.</p>}
          {!health.isLoading && !health.isError && findings.length === 0 && <p className="overview-inline-note">No health findings were reported by the local checks.</p>}
          {quality.isError && <p className="overview-inline-note">Quality analysis could not be loaded.</p>}
        </section>

        <section className="overview-card">
          <div className="overview-card-heading">
            <div><span className="eyebrow">SYNCHRONIZATION</span><h2>Remote connections</h2></div>
            <button type="button" className="text-action" onClick={() => setMode("manage")}>Manage ↗</button>
          </div>
          {(remotes.data ?? []).length === 0 ? <EmptyState>No remotes configured. Add one from Git Management.</EmptyState> : (
            <div className="overview-resource-list">
              {(remotes.data ?? []).map((remote) => (
                <div className="overview-resource-row" key={remote.name}>
                  <span className="overview-resource-icon">⇄</span>
                  <div><strong>{remote.name}</strong><span title={remote.fetch_url}>{remote.fetch_url}</span></div>
                  <span className="state-pill state-neutral">Remote</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="overview-card">
          <div className="overview-card-heading">
            <div><span className="eyebrow">PARALLEL DEVELOPMENT</span><h2>Worktree tasks</h2></div>
            <button type="button" className="text-action" onClick={() => setMode("manage")}>Open tasks ↗</button>
          </div>
          {tasks.isLoading && <p className="muted">Loading worktree tasks…</p>}
          {(tasks.data ?? []).length === 0 && !tasks.isLoading ? <EmptyState>No task workspaces yet.</EmptyState> : (
            <div className="overview-resource-list">
              {activeTasks.slice(0, 4).map((task) => (
                <div className="overview-resource-row" key={task.id}>
                  <span className="overview-resource-icon">⑂</span>
                  <div><strong>{task.title}</strong><span>{task.branch} · {task.status}</span></div>
                  <span className="state-pill state-neutral">{task.status}</span>
                </div>
              ))}
              {activeTasks.length === 0 && <p className="overview-inline-note">All registered task workspaces are marked done.</p>}
            </div>
          )}
        </section>
      </div>
      <p className="overview-footnote">Health and quality results are local heuristic checks, not a comprehensive vulnerability or historical-secret scan.</p>
    </section>
  );
}
