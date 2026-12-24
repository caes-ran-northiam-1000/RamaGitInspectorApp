import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as gh from "../../services/git-api/github";
import { useCommand } from "../../hooks/useCommand";
import { useSelectionStore } from "../../stores/selectionStore";
import { EmptyState } from "../common/EmptyState";

type View = "issues" | "pulls";
type Filter = "open" | "closed" | "all";

export function GitHubPanel() {
  const run = useCommand();
  const queryClient = useQueryClient();
  const repoPath = useSelectionStore((state) => state.repoPath);
  const [message, setMessage] = useState<string | null>(null);
  const [selected, setSelected] = useState("");
  const [view, setView] = useState<View>("issues");
  const [filter, setFilter] = useState<Filter>("open");
  const [issueTitle, setIssueTitle] = useState("");
  const [issueBody, setIssueBody] = useState("");
  const [prTitle, setPrTitle] = useState("");
  const [prHead, setPrHead] = useState("");
  const [prBase, setPrBase] = useState("");
  const [prBody, setPrBody] = useState("");
  const [draft, setDraft] = useState(false);

  const account = useQuery({
    queryKey: ["github", "account"],
    queryFn: gh.githubAccount,
    retry: false,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });

  const repositories = useQuery({
    queryKey: ["github", "repositories"],
    queryFn: gh.githubRepositories,
    enabled: Boolean(account.data),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const repository = useMemo(() => {
    const selectedRepo = repositories.data?.find((item) => item.full_name === selected);
    return selectedRepo ?? repositories.data?.[0] ?? null;
  }, [repositories.data, selected]);

  useEffect(() => {
    if (!repository) return;
    setPrBase(repository.default_branch ?? "");
  }, [repository]);

  const issues = useQuery({
    queryKey: ["github", "issues", repository?.full_name ?? "", filter],
    queryFn: () => repository
      ? gh.githubIssues(repository.full_name, filter)
      : Promise.reject(new Error("No repository selected")),
    enabled: Boolean(repository && view === "issues"),
    staleTime: 20_000,
  });

  const pulls = useQuery({
    queryKey: ["github", "pull-requests", repository?.full_name ?? "", filter],
    queryFn: () => repository
      ? gh.githubPullRequests(repository.full_name, filter)
      : Promise.reject(new Error("No repository selected")),
    enabled: Boolean(repository && view === "pulls"),
    staleTime: 20_000,
  });

  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["github"] });
    setMessage("GitHub CLI status and repository data refreshed.");
  };

  const openTerminal = async () => {
    if (!repoPath) return;
    await run(() => gh.openGitHubTerminal(repoPath));
  };

  const createIssue = async (event: FormEvent) => {
    event.preventDefault();
    if (!repository || !issueTitle.trim()) return;
    const created = await run(() => gh.githubCreateIssue(repository.full_name, issueTitle.trim(), issueBody));
    if (created) {
      setIssueTitle("");
      setIssueBody("");
      void queryClient.invalidateQueries({ queryKey: ["github", "issues", repository.full_name] });
      setMessage(`Created issue #${created.number}.`);
    }
  };

  const createPull = async (event: FormEvent) => {
    event.preventDefault();
    if (!repository || !prTitle.trim() || !prHead.trim() || !prBase.trim()) return;
    const created = await run(() => gh.githubCreatePullRequest(
      repository.full_name,
      prTitle.trim(),
      prHead.trim(),
      prBase.trim(),
      prBody,
      draft,
    ));
    if (created) {
      setPrTitle("");
      setPrHead("");
      setPrBody("");
      setDraft(false);
      void queryClient.invalidateQueries({ queryKey: ["github", "pull-requests", repository.full_name] });
      setMessage(`Created pull request #${created.number}.`);
    }
  };

  if (account.isLoading) return <EmptyState>Checking local GitHub CLI authentication...</EmptyState>;

  if (!account.data) {
    return (
      <div className="github-connect-content">
        <div className="github-connect-header">
          <div>
            <h3>GitHub Collaboration</h3>
            <p className="muted">Use the GitHub CLI already installed and authenticated on this Mac.</p>
          </div>
        </div>
        <div className="github-connect-card">
          <div className="github-connect-icon">GitHub CLI</div>
          <h4>Authenticate locally in Terminal</h4>
          <p className="muted">
            Rama does not use a Rama-owned GitHub App, OAuth client ID or separately stored token.
            GitHub account, repository, issue and pull-request features use your local GitHub CLI session.
          </p>
          <pre><code>gh auth login{"\n"}gh auth setup-git{"\n"}gh auth status</code></pre>
          {message && <p className="muted" role="status">{message}</p>}
          <div className="panel-actions">
            <button className="primary" onClick={() => void openTerminal()} disabled={!repoPath}>Open Terminal</button>
            <button onClick={() => void refresh()}>Refresh status</button>
          </div>
          <p className="github-connect-note">
            Local Git operations remain available without GitHub CLI. SSH keys and Git credential helpers
            are used by the local Git executable for remote fetch, pull and push.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="github-connect-content">
      <div className="github-connect-header">
        <div>
          <h3>GitHub Collaboration</h3>
          <p className="muted">Authenticated locally as <strong>{account.data.login}</strong>. Credentials remain managed by GitHub CLI.</p>
        </div>
        <div className="panel-actions">
          <button onClick={() => void openTerminal()} disabled={!repoPath}>Open Terminal</button>
          <button onClick={() => void refresh()}>Refresh</button>
        </div>
      </div>

      {message && <div className="panel-message" role="status">{message}</div>}

      {repositories.isLoading ? (
        <EmptyState>Loading repositories from GitHub CLI...</EmptyState>
      ) : repositories.isError ? (
        <EmptyState>Could not list repositories. Check gh auth status and your repository permissions in Terminal.</EmptyState>
      ) : (
        <>
          <label className="form-field">
            <span>Repository</span>
            <select value={repository?.full_name ?? ""} onChange={(event) => setSelected(event.target.value)}>
              {(repositories.data ?? []).map((item) => (
                <option key={item.full_name} value={item.full_name}>{item.full_name}</option>
              ))}
            </select>
          </label>

          {!repository ? (
            <EmptyState>No repositories were returned by GitHub CLI.</EmptyState>
          ) : (
            <>
              <div className="panel-actions">
                <button className={view === "issues" ? "primary" : ""} onClick={() => setView("issues")}>Issues</button>
                <button className={view === "pulls" ? "primary" : ""} onClick={() => setView("pulls")}>Pull requests</button>
                <select value={filter} onChange={(event) => setFilter(event.target.value as Filter)} aria-label="Filter GitHub items">
                  <option value="open">Open</option>
                  <option value="closed">Closed</option>
                  <option value="all">All</option>
                </select>
              </div>

              {view === "issues" ? (
                <div className="github-item-list">
                  {issues.isLoading ? <p className="muted">Loading issues...</p> : null}
                  {(issues.data ?? []).map((item) => (
                    <a className="github-item" href={item.html_url} target="_blank" rel="noreferrer" key={item.number}>
                      <strong>#{item.number} {item.title}</strong>
                      <span className="muted">{item.state} · {item.user.login}</span>
                    </a>
                  ))}
                  {!issues.isLoading && (issues.data ?? []).length === 0 && <EmptyState>No issues found.</EmptyState>}
                </div>
              ) : (
                <div className="github-item-list">
                  {pulls.isLoading ? <p className="muted">Loading pull requests...</p> : null}
                  {(pulls.data ?? []).map((item) => (
                    <a className="github-item" href={item.html_url} target="_blank" rel="noreferrer" key={item.number}>
                      <strong>#{item.number} {item.title}</strong>
                      <span className="muted">{item.state}{item.draft ? " · draft" : ""} · {item.head.ref} → {item.base.ref}</span>
                    </a>
                  ))}
                  {!pulls.isLoading && (pulls.data ?? []).length === 0 && <EmptyState>No pull requests found.</EmptyState>}
                </div>
              )}

              <div className="github-form-grid">
                <form className="github-form-card" onSubmit={(event) => void createIssue(event)}>
                  <h4>Create issue</h4>
                  <label className="form-field">
                    <span>Title</span>
                    <input aria-label="Issue title" value={issueTitle} onChange={(event) => setIssueTitle(event.target.value)} maxLength={256} required />
                  </label>
                  <label className="form-field">
                    <span>Description</span>
                    <textarea aria-label="Issue description" value={issueBody} onChange={(event) => setIssueBody(event.target.value)} rows={3} />
                  </label>
                  <button className="primary" disabled={!issueTitle.trim()}>Create issue</button>
                </form>

                <form className="github-form-card" onSubmit={(event) => void createPull(event)}>
                  <h4>Create pull request</h4>
                  <label className="form-field">
                    <span>Title</span>
                    <input aria-label="Pull request title" value={prTitle} onChange={(event) => setPrTitle(event.target.value)} maxLength={256} required />
                  </label>
                  <div className="form-row">
                    <label className="form-field">
                      <span>Head branch (must be pushed)</span>
                      <input aria-label="Head branch" value={prHead} onChange={(event) => setPrHead(event.target.value)} required />
                    </label>
                    <label className="form-field">
                      <span>Base branch</span>
                      <input aria-label="Base branch" value={prBase} onChange={(event) => setPrBase(event.target.value)} required />
                    </label>
                  </div>
                  <label className="form-field">
                    <span>Description</span>
                    <textarea aria-label="Pull request description" value={prBody} onChange={(event) => setPrBody(event.target.value)} rows={3} />
                  </label>
                  <label className="check-field">
                    <input type="checkbox" checked={draft} onChange={(event) => setDraft(event.target.checked)} />
                    <span>Create as draft</span>
                  </label>
                  <button className="primary" disabled={!prTitle.trim() || !prHead.trim() || !prBase.trim()}>Create pull request</button>
                </form>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
