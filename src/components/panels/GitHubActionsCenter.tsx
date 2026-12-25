
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-shell";
import { open as chooseArchive, save } from "@tauri-apps/plugin-dialog";
import { useCommand } from "../../hooks/useCommand";
import * as gh from "../../services/git-api/github";
import type { OAuthGitHubWorkflowArtifactInspection } from "../../types/github";

type Props = { owner: string; repo: string; defaultBranch: string };

export function GitHubActionsCenter({ owner, repo, defaultBranch }: Props) {
  const run = useCommand();
  const client = useQueryClient();
  const [selectedRun, setSelectedRun] = useState<number | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [workflowId, setWorkflowId] = useState("");
  const [branch, setBranch] = useState(defaultBranch);
  const [inputsText, setInputsText] = useState("{}");
  const [notice, setNotice] = useState<string | null>(null);
  const [archiveInspection, setArchiveInspection] = useState<OAuthGitHubWorkflowArtifactInspection | null>(null);
  const repositoryAccess = useQuery({
    queryKey: ["github", "oauth", "repository-access", `${owner}/${repo}`],
    queryFn: () => gh.githubRepositoryAccess(owner, repo),
    enabled: Boolean(owner && repo),
    retry: false,
    staleTime: 30_000,
  });
  const hasRepositoryWrite = Boolean(repositoryAccess.data?.permissions.push || repositoryAccess.data?.permissions.maintain || repositoryAccess.data?.permissions.admin);

  const workflows = useQuery({
    queryKey: ["github", "oauth", "workflows", owner, repo],
    queryFn: () => gh.githubListWorkflows(owner, repo),
    enabled: Boolean(owner && repo),
    retry: false,
  });
  const runs = useQuery({
    queryKey: ["github", "oauth", "actions", `${owner}/${repo}`],
    queryFn: () => gh.githubListWorkflowRuns(owner, repo),
    enabled: Boolean(owner && repo),
    retry: false,
    refetchInterval: 30_000,
  });
  useEffect(() => {
    if (!workflows.data?.length) return;
    if (!workflows.data.some((item) => String(item.id) === workflowId)) setWorkflowId(String(workflows.data[0].id));
  }, [workflows.data, workflowId]);
  useEffect(() => {
    if (!runs.data?.length) { setSelectedRun(null); return; }
    if (!runs.data.some((item) => item.id === selectedRun)) setSelectedRun(runs.data[0].id);
  }, [runs.data, selectedRun]);

  const jobs = useQuery({
    queryKey: ["github", "oauth", "action-jobs", owner, repo, selectedRun ?? 0],
    queryFn: () => gh.githubListWorkflowJobs(owner, repo, selectedRun!),
    enabled: selectedRun !== null,
    retry: false,
    refetchInterval: 15_000,
  });
  const artifacts = useQuery({
    queryKey: ["github", "oauth", "action-artifacts", owner, repo, selectedRun ?? 0],
    queryFn: () => gh.githubListWorkflowArtifacts(owner, repo, selectedRun!),
    enabled: selectedRun !== null,
    retry: false,
  });
  const jobLogs = useQuery({
    queryKey: ["github", "oauth", "action-job-logs", owner, repo, selectedJobId ?? 0],
    queryFn: () => gh.githubGetWorkflowJobLogs(owner, repo, selectedJobId!),
    enabled: selectedJobId !== null,
    retry: false,
    staleTime: 60_000,
  });
  useEffect(() => { setSelectedJobId(null); }, [selectedRun, owner, repo]);

  const inspectArchive = async (archivePath: string) => {
    const inspection = await run(() => gh.githubInspectWorkflowArtifactArchive(archivePath));
    if (inspection) {
      setArchiveInspection(inspection);
      setNotice(
        inspection.has_unsafe_paths || inspection.has_symlinks
          ? "Archive inspected. Unsafe paths or symbolic links were found; do not extract it."
          : "Archive inspected without extracting its contents.",
      );
    }
  };

  const inspectLocalArchive = async () => {
    const selected = await chooseArchive({
      multiple: false,
      directory: false,
      filters: [{ name: "ZIP archive", extensions: ["zip"] }],
    });
    const archivePath = Array.isArray(selected) ? selected[0] : selected;
    if (archivePath) await inspectArchive(archivePath);
  };

  const downloadArtifact = async (artifact: NonNullable<typeof artifacts.data>[number]) => {
    if (artifact.expired) return;
    const destinationPath = await save({
      defaultPath: `${artifact.name}.zip`,
      filters: [{ name: "ZIP archive", extensions: ["zip"] }],
    });
    if (!destinationPath) return;
    const savedPath = await run(() => gh.githubDownloadWorkflowArtifact(owner, repo, artifact.id, destinationPath));
    if (savedPath) {
      setNotice(`Artifact saved to ${savedPath}`);
      await inspectArchive(savedPath);
    }
  };

  const active = runs.data?.find((item) => item.id === selectedRun);
  const refresh = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["github", "oauth", "actions", `${owner}/${repo}`] }),
      client.invalidateQueries({ queryKey: ["github", "oauth", "action-jobs", owner, repo] }),
      client.invalidateQueries({ queryKey: ["github", "oauth", "action-artifacts", owner, repo] }),
      client.invalidateQueries({ queryKey: ["github", "oauth", "action-job-logs", owner, repo] }),
      client.invalidateQueries({ queryKey: ["github", "oauth", "workflows", owner, repo] }),
    ]);
  };
  const dispatch = async () => {
    let inputs: Record<string, unknown>;
    try {
      const parsed: unknown = JSON.parse(inputsText);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("inputs must be a JSON object");
      inputs = parsed as Record<string, unknown>;
    } catch {
      setNotice("Workflow inputs must be a valid JSON object.");
      return;
    }
    const result = await run(async () => {
      await gh.githubDispatchWorkflow(owner, repo, workflowId, branch.trim(), inputs);
      return true;
    });
    if (result) {
      setNotice("Workflow dispatch requested.");
      await refresh();
    }
  };
  const rerun = async (failedOnly: boolean) => {
    if (!selectedRun) return;
    const result = await run(async () => {
      await gh.githubRerunWorkflow(owner, repo, selectedRun, failedOnly);
      return true;
    });
    if (result) {
      setNotice(failedOnly ? "Failed jobs queued for rerun." : "Workflow queued for rerun.");
      await refresh();
    }
  };
  const cancel = async () => {
    if (!selectedRun) return;
    const result = await run(async () => {
      await gh.githubCancelWorkflow(owner, repo, selectedRun);
      return true;
    });
    if (result) {
      setNotice("Workflow cancellation requested.");
      await refresh();
    }
  };

  return (
    <section className="github-resource-view github-actions-center">
      <div className="github-panel-section-title">
        <div><h4>GitHub Actions Control Center</h4><p className="muted small">Inspect workflow execution, jobs and steps; rerun or cancel work.</p>
          {repositoryAccess.data && <p className="muted small">Repository access: {hasRepositoryWrite ? "Write-enabled" : "Read-only"}</p>}
        </div>
        <button onClick={() => void refresh()}>Refresh</button>
      </div>
      {workflows.isError && <p className="github-inline-error" role="alert">Could not load workflows. <button onClick={() => void workflows.refetch()}>Retry</button></p>}
      <div className="management-card">
        <h4>Dispatch a workflow</h4>
        <div className="form-row">
          <label className="form-field"><span>Workflow</span><select value={workflowId} onChange={(e) => setWorkflowId(e.target.value)}>{(workflows.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name} · {item.state}</option>)}</select></label>
          <label className="form-field"><span>Branch / ref</span><input value={branch} onChange={(e) => setBranch(e.target.value)} /></label>
        </div>
        <label className="form-field"><span>Inputs (JSON object)</span><textarea rows={3} value={inputsText} onChange={(e) => setInputsText(e.target.value)} spellCheck={false} /></label>
        <button className="primary" disabled={!workflowId || !branch.trim() || workflows.isLoading || repositoryAccess.isLoading || (!repositoryAccess.data || !hasRepositoryWrite)} onClick={() => void dispatch()}>Run workflow</button>
      </div>

      <div className="github-actions-layout">
        <section>
          <div className="github-panel-section-title"><h4>Recent runs</h4><span className="badge">{runs.data?.length ?? 0}</span></div>
          {runs.isLoading && <p className="muted">Loading workflow runs…</p>}
          {runs.isError && <p className="github-inline-error" role="alert">Could not load workflow runs. <button onClick={() => void runs.refetch()}>Retry</button></p>}
          {(runs.data ?? []).map((item) => {
            const result = item.conclusion ?? item.status;
            return (
              <button className={selectedRun === item.id ? "github-action-run selected" : "github-action-run"} key={item.id} onClick={() => setSelectedRun(item.id)}>
                <strong>{item.display_title || item.name || `Run #${item.run_number}`}</strong>
                <span className="muted small">{item.head_branch} · {item.event} · {new Date(item.created_at).toLocaleString()}</span>
                <span className={result === "success" ? "badge ok" : ["failure", "cancelled", "timed_out"].includes(result) ? "badge warn" : "badge"}>{result}</span>
              </button>
            );
          })}
          {runs.data?.length === 0 && <p className="muted">No workflow runs returned.</p>}
        </section>
        <section>
          <div className="github-panel-section-title"><h4>Execution detail</h4>{active && <button onClick={() => void open(active.html_url)}>Open on GitHub</button>}</div>
          {active ? (
            <>
              <div className="github-resource-card">
                <div className="github-resource-card-main"><strong>{active.display_title || active.name}</strong><span className="muted small">Run #{active.run_number} · {active.head_branch} · {active.event}</span></div>
                <div className="github-resource-card-actions">
                  <button onClick={() => void rerun(false)} disabled={!repositoryAccess.data || !hasRepositoryWrite || repositoryAccess.isLoading || active.status === "in_progress" || active.status === "queued"}>Rerun</button>
                  <button onClick={() => void rerun(true)} disabled={!repositoryAccess.data || !hasRepositoryWrite || repositoryAccess.isLoading || active.status === "in_progress" || active.status === "queued"}>Rerun failed</button>
                  <button className="danger" onClick={() => void cancel()} disabled={!repositoryAccess.data || !hasRepositoryWrite || repositoryAccess.isLoading || !["in_progress", "queued", "waiting", "requested", "pending"].includes(active.status)}>Cancel</button>
                </div>
              </div>
              <h4>Jobs and steps</h4>
              {jobs.isLoading && <p className="muted">Loading jobs…</p>}
              {jobs.isError && <p className="github-inline-error" role="alert">Could not load job details. <button onClick={() => void jobs.refetch()}>Retry</button></p>}
              {(jobs.data ?? []).map((job) => (
                <details className="github-action-job" key={job.id}>
                  <summary><strong>{job.name}</strong><span className={job.conclusion === "success" ? "badge ok" : job.conclusion === "failure" ? "badge warn" : "badge"}>{job.conclusion ?? job.status}</span></summary>
                  {(job.steps ?? []).map((step) => <div className="github-action-step" key={step.number}><span>{step.number}. {step.name}</span><span className="muted small">{step.conclusion ?? step.status}</span></div>)}
                  <div className="form-row">
                    <button onClick={() => setSelectedJobId(job.id)}>View logs in Rama</button>
                    <button onClick={() => void open(job.html_url)}>Open job on GitHub</button>
                  </div>
                  {selectedJobId === job.id && (
                    <div className="github-action-logs">
                      {jobLogs.isLoading && <p className="muted">Downloading job logs…</p>}
                      {jobLogs.isError && <p className="github-inline-error" role="alert">Logs could not be loaded. <button onClick={() => void jobLogs.refetch()}>Retry</button></p>}
                      {jobLogs.data && (
                        <>
                          {jobLogs.data.truncated && <p className="muted small">Showing the first 1 MiB. Open the job on GitHub for the complete log.</p>}
                          <pre style={{ maxHeight: 320, overflow: "auto", whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{jobLogs.data.content}</pre>
                        </>
                      )}
                    </div>
                  )}
                </details>
              ))}
              {jobs.data?.length === 0 && <p className="muted">No jobs were returned for this run.</p>}
              <div className="management-card">
                <div className="github-panel-section-title"><h4>Run artifacts</h4><span className="badge">{artifacts.data?.length ?? 0}</span></div>
                {artifacts.isLoading && <p className="muted">Loading artifact inventory…</p>}
                {artifacts.isError && <p className="github-inline-error" role="alert">Could not load artifacts. <button onClick={() => void artifacts.refetch()}>Retry</button></p>}
                {(artifacts.data ?? []).map((artifact) => (
                  <div className="github-action-step" key={artifact.id}>
                    <span><strong>{artifact.name}</strong><span className="muted small"> · {(artifact.size_in_bytes / (1024 * 1024)).toFixed(2)} MiB{artifact.expires_at ? ` · expires ${new Date(artifact.expires_at).toLocaleDateString()}` : ""}</span></span>
                    <div className="github-action-artifact-actions">
                      <span className={artifact.expired ? "badge warn" : "badge"}>{artifact.expired ? "Expired" : "Available"}</span>
                      <button disabled={artifact.expired || repositoryAccess.isLoading || !repositoryAccess.data?.permissions.pull} onClick={() => void downloadArtifact(artifact)}>Save ZIP</button>
                    </div>
                  </div>
                ))}
                {artifacts.data?.length === 0 && <p className="muted">This run has no downloadable artifacts.</p>}
                {(artifacts.data?.length ?? 0) > 0 && active && <button onClick={() => void open(active.html_url)}>Open run to download artifacts</button>}
              </div>
              <div className="management-card github-action-archive-inspector">
                <div className="github-panel-section-title">
                  <div>
                    <h4>ZIP archive inspection</h4>
                    <p className="muted small">Inspect file names and ZIP metadata only. Rama never extracts archive contents.</p>
                  </div>
                  <button onClick={() => void inspectLocalArchive()}>Inspect local ZIP…</button>
                </div>
                {archiveInspection && (
                  <>
                    <div className="github-action-archive-summary">
                      <span className="badge">{archiveInspection.entry_count} entries</span>
                      <span className="muted small">{(archiveInspection.archive_size_bytes / (1024 * 1024)).toFixed(2)} MiB compressed · {(archiveInspection.total_uncompressed_bytes / (1024 * 1024)).toFixed(2)} MiB listed contents</span>
                    </div>
                    <div className="github-action-archive-warnings">
                      {archiveInspection.has_unsafe_paths && <span className="badge warn">Unsafe paths</span>}
                      {archiveInspection.has_symlinks && <span className="badge warn">Symbolic links</span>}
                      {archiveInspection.has_encrypted_entries && <span className="badge warn">Encrypted entries</span>}
                      {archiveInspection.entries.some((entry) => entry.suspicious_compression) && <span className="badge warn">Suspicious compression</span>}
                      {!archiveInspection.has_unsafe_paths && !archiveInspection.has_symlinks && !archiveInspection.has_encrypted_entries && !archiveInspection.entries.some((entry) => entry.suspicious_compression) && <span className="badge ok">No structural warnings</span>}
                    </div>
                    <div className="github-action-archive-list">
                      {archiveInspection.entries.map((entry, index) => (
                        <div className="github-action-archive-entry" key={index}>
                          <div className="github-action-archive-entry-name">
                            <strong>{entry.name}</strong>
                            <span className="muted small">{entry.is_directory ? "Directory" : "File"} · method {entry.compression_method} · {(entry.size_bytes / (1024 * 1024)).toFixed(2)} MiB</span>
                          </div>
                          <div className="github-action-archive-warnings">
                            {entry.unsafe_path && <span className="badge warn">Unsafe path</span>}
                            {entry.is_symlink && <span className="badge warn">Symlink</span>}
                            {entry.encrypted && <span className="badge warn">Encrypted</span>}
                            {entry.suspicious_compression && <span className="badge warn">High ratio/size</span>}
                          </div>
                        </div>
                      ))}
                      {archiveInspection.entries.length === 0 && <p className="muted small">This archive contains no entries.</p>}
                    </div>
                  </>
                )}
              </div>
            </>
          ) : <p className="muted">Select a run to inspect jobs and steps.</p>}
        </section>
      </div>
      {notice && <p className="github-notice" role="status">{notice}</p>}
      <p className="muted small">Rama previews bounded, redacted job logs and can save available artifact ZIPs to a location you choose. Full logs remain available on GitHub.</p>
    </section>
  );
}
