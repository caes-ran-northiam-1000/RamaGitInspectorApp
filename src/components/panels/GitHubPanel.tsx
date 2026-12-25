import { useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-shell";
import { useCommand } from "../../hooks/useCommand";
import { useOperation } from "../../hooks/useOperation";
import { pickFolder, activateRepository } from "../../services/repoActions";
import { nameFromUrl } from "../dialogs/CloneDialog";
import { EmptyState } from "../common/EmptyState";
import * as gh from "../../services/git-api/github";
import { GitHubReviewStudio } from "./GitHubReviewStudio";
import { GitHubActionsCenter } from "./GitHubActionsCenter";
import type {
  GitHubDeviceFlow,
  OAuthGitHubIssue,
  OAuthGitHubRepository,
} from "../../types/github";

type RepositoryFilter = "all" | "public" | "private";
type RepositoryView = "pulls" | "branches" | "issues" | "actions" | "review";
type PullState = "open" | "closed" | "all";
type MergeMethod = "merge" | "squash" | "rebase";

export function GitHubPanel() {
  const run = useCommand();
  const operation = useOperation();
  const queryClient = useQueryClient();
  const [device, setDevice] = useState<GitHubDeviceFlow | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [repoQuery, setRepoQuery] = useState("");
  const [repoFilter, setRepoFilter] = useState<RepositoryFilter>("all");
  const [selectedName, setSelectedName] = useState("");
  const [view, setView] = useState<RepositoryView>("pulls");
  const [pullState, setPullState] = useState<PullState>("open");
  const [issueState, setIssueState] = useState<"open" | "closed" | "all">("open");
  const [showCreateRepo, setShowCreateRepo] = useState(false);
  const [newRepoName, setNewRepoName] = useState("");
  const [newRepoDescription, setNewRepoDescription] = useState("");
  const [newRepoPrivate, setNewRepoPrivate] = useState(true);
  const [issueTitle, setIssueTitle] = useState("");
  const [issueBody, setIssueBody] = useState("");
  const [issueLabels, setIssueLabels] = useState("");
  const [prTitle, setPrTitle] = useState("");
  const [prBody, setPrBody] = useState("");
  const [prHead, setPrHead] = useState("");
  const [prBase, setPrBase] = useState("");
  const [prDraft, setPrDraft] = useState(false);
  const [mergeMethods, setMergeMethods] = useState<Record<number, MergeMethod>>({});

  const account = useQuery({
    queryKey: ["github", "oauth", "account"],
    queryFn: gh.githubCheckAuth,
    retry: false,
    staleTime: 15_000,
    refetchOnWindowFocus: true,
  });

  const repositories = useQuery({
    queryKey: ["github", "oauth", "repositories"],
    queryFn: gh.githubListRepos,
    enabled: Boolean(account.data),
    retry: false,
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const selectedRepository = useMemo(() => {
    const rows = repositories.data ?? [];
    return rows.find((repo) => repo.full_name === selectedName) ?? rows[0] ?? null;
  }, [repositories.data, selectedName]);

  const [owner, repoName] = selectedRepository?.full_name.split("/", 2) ?? ["", ""];

  const repositoryAccess = useQuery({
    queryKey: ["github", "oauth", "repository-access", selectedRepository?.full_name ?? ""],
    queryFn: () => gh.githubRepositoryAccess(owner, repoName),
    enabled: Boolean(selectedRepository),
    retry: false,
    staleTime: 30_000,
  });
  const hasRepositoryWrite = Boolean(repositoryAccess.data?.permissions.push || repositoryAccess.data?.permissions.maintain || repositoryAccess.data?.permissions.admin);

  const filteredRepositories = useMemo(() => {
    const query = repoQuery.trim().toLowerCase();
    return (repositories.data ?? []).filter((repo) => {
      const matchesQuery = !query
        || repo.full_name.toLowerCase().includes(query)
        || (repo.description ?? "").toLowerCase().includes(query);
      const matchesFilter = repoFilter === "all"
        || (repoFilter === "private" ? repo.private : !repo.private);
      return matchesQuery && matchesFilter;
    });
  }, [repositories.data, repoQuery, repoFilter]);

  const pullRequests = useQuery({
    queryKey: ["github", "oauth", "pulls", selectedRepository?.full_name ?? "", pullState],
    queryFn: () => gh.githubListPrs(owner, repoName, pullState),
    enabled: Boolean(selectedRepository && (view === "pulls" || view === "review")),
    retry: false,
  });
  const branches = useQuery({
    queryKey: ["github", "oauth", "branches", selectedRepository?.full_name ?? ""],
    queryFn: () => gh.githubListBranches(owner, repoName),
    enabled: Boolean(selectedRepository && view === "branches"),
    retry: false,
  });
  const issues = useQuery({
    queryKey: ["github", "oauth", "issues", selectedRepository?.full_name ?? "", issueState],
    queryFn: () => gh.githubListIssues(owner, repoName, issueState),
    enabled: Boolean(selectedRepository && view === "issues"),
    retry: false,
  });
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["github", "oauth"] });
    setNotice("GitHub data refreshed.");
  };

  const connect = async () => {
    setAuthBusy(true);
    setNotice(null);
    try {
      const flow = await run(() => gh.githubStartDeviceFlow());
      if (!flow) return;
      setDevice(flow);
      try {
        await open(flow.verification_uri);
      } catch {
        setNotice("Open github.com/login/device in your browser and enter the displayed code.");
      }
      try {
        await navigator.clipboard.writeText(flow.user_code);
        setNotice("Verification code copied. Enter it in the GitHub browser page.");
      } catch {
        setNotice("Enter the displayed code in the GitHub browser page. You can copy it manually.");
      }
      const user = await run(() => gh.githubPollToken(flow.device_code, flow.interval, flow.expires_in));
      if (user) {
        setDevice(null);
        await queryClient.invalidateQueries({ queryKey: ["github", "oauth"] });
        setNotice(`Connected as @${user.login}.`);
      } else {
        setDevice(null);
        setNotice("GitHub authorization was not completed. Start a new connection to try again.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "GitHub authorization could not be completed.");
      setDevice(null);
    } finally {
      setAuthBusy(false);
    }
  };

  const copyCode = async () => {
    if (!device) return;
    try {
      await navigator.clipboard.writeText(device.user_code);
      setNotice("Verification code copied.");
    } catch {
      setNotice("Clipboard access is unavailable. Select and copy the displayed code.");
    }
  };

  const disconnect = async () => {
    setAuthBusy(true);
    try {
      const disconnected = await run(async () => {
        await gh.githubLogout();
        return true;
      });
      if (!disconnected) return;
      setDevice(null);
      setNotice("GitHub account disconnected. The saved token was removed from Keychain.");
      await queryClient.invalidateQueries({ queryKey: ["github", "oauth"] });
    } finally {
      setAuthBusy(false);
    }
  };

  const openExternal = async (url: string) => {
    try {
      await open(url);
    } catch {
      setNotice("Could not open the system browser.");
    }
  };

  const createRepository = async (event: FormEvent) => {
    event.preventDefault();
    if (!newRepoName.trim()) return;
    const created = await run(() => gh.githubCreateRepo(
      newRepoName.trim(),
      newRepoDescription.trim(),
      newRepoPrivate,
    ));
    if (created) {
      setSelectedName(created.full_name);
      setShowCreateRepo(false);
      setNewRepoName("");
      setNewRepoDescription("");
      setNewRepoPrivate(true);
      setNotice(`Created ${created.full_name}.`);
      await queryClient.invalidateQueries({ queryKey: ["github", "oauth", "repositories"] });
    }
  };

  const cloneRepository = async (repository: OAuthGitHubRepository) => {
    const parent = await pickFolder("Choose where to clone this repository");
    if (!parent) return;
    let destination: string | null = null;
    const cloned = await operation("Clone GitHub repository", async (opId) => {
      destination = await gh.githubCloneRepo(
        repository.clone_url,
        parent,
        nameFromUrl(repository.clone_url) || repository.name,
        null,
        opId,
      );
    });
    if (cloned && destination) {
      await activateRepository(destination);
      setNotice(`Cloned and opened ${repository.full_name}.`);
    }
  };

  const createIssue = async (event: FormEvent) => {
    event.preventDefault();
    if (!selectedRepository || !issueTitle.trim()) return;
    if (!repositoryAccess.data || !hasRepositoryWrite) {
      setNotice("Your GitHub account does not have permission to create issues in this repository.");
      return;
    }
    const labels = issueLabels.split(",").map((label) => label.trim()).filter(Boolean);
    if (labels.length > 20 || labels.some((label) => label.length > 50)) {
      setNotice("Use at most 20 issue labels, each no longer than 50 characters.");
      return;
    }
    const created = await run(() => gh.githubCreateOAuthIssue(
      owner,
      repoName,
      issueTitle.trim(),
      issueBody,
      labels,
    ));
    if (created) {
      setIssueTitle("");
      setIssueBody("");
      setIssueLabels("");
      setNotice(`Created issue #${created.number}.`);
      await queryClient.invalidateQueries({
        queryKey: ["github", "oauth", "issues", selectedRepository.full_name],
      });
      await queryClient.invalidateQueries({
        queryKey: ["github", "oauth", "repositories"],
      });
    }
  };

  const updateIssueState = async (issue: OAuthGitHubIssue) => {
    if (!repositoryAccess.data || !hasRepositoryWrite) {
      setNotice("Your GitHub account does not have permission to update issues in this repository.");
      return;
    }
    const nextState = issue.state === "open" ? "closed" : "open";
    const updated = await run(() => gh.githubSetIssueState(owner, repoName, issue.number, nextState));
    if (updated) {
      setNotice(nextState === "closed" ? "Closed issue #" + issue.number + "." : "Reopened issue #" + issue.number + ".");
      await queryClient.invalidateQueries({
        queryKey: ["github", "oauth", "issues", selectedRepository?.full_name ?? ""],
      });
    }
  };

  const createPullRequest = async (event: FormEvent) => {
    event.preventDefault();
    const effectiveBase = prBase.trim() || selectedRepository?.default_branch || "main";
    if (!selectedRepository || !prTitle.trim() || !prHead.trim() || !effectiveBase) return;
    const created = await run(() => gh.githubCreatePr(
      owner,
      repoName,
      prTitle.trim(),
      prBody,
      prHead.trim(),
      effectiveBase,
      prDraft,
    ));
    if (created) {
      setPrTitle("");
      setPrBody("");
      setPrHead("");
      setPrDraft(false);
      setNotice(`Created pull request #${created.number}.`);
      await queryClient.invalidateQueries({ queryKey: ["github", "oauth", "pulls", selectedRepository.full_name] });
    }
  };

  const mergePullRequest = async (number: number) => {
    const method = mergeMethods[number] ?? "squash";
    const result = await run(() => gh.githubMergePr(owner, repoName, number, method, null));
    if (result?.merged) {
      setNotice(`Pull request #${number} merged using ${method}.`);
      await queryClient.invalidateQueries({ queryKey: ["github", "oauth", "pulls", selectedRepository?.full_name ?? "", pullState] });
    }
  };

  if (account.isLoading) {
    return <div className="github-panel-state"><span className="spinner" /> Checking GitHub Keychain session…</div>;
  }

  if (account.isError) {
    return (
      <section className="github-auth-card">
        <h3>GitHub connection unavailable</h3>
        <p className="muted">{account.error instanceof Error ? account.error.message : "Could not check the saved GitHub session."}</p>
        <button className="primary" onClick={() => void account.refetch()}>Retry</button>
      </section>
    );
  }

  if (!account.data) {
    return (
      <section className="github-auth-card">
        <div className="github-auth-brand">
          <span className="github-auth-mark" aria-hidden="true">GH</span>
          <div>
            <h3>Connect GitHub Account</h3>
            <p className="muted">Authorize Rama Git Inspector using GitHub Device Flow.</p>
          </div>
        </div>
        <p>
          The access token is stored in macOS Keychain by the Rust backend. It is never sent to the webview or saved in browser storage.
        </p>
        {device && (
          <div className="github-device-code">
            <span className="section-title">Your one-time verification code</span>
            <div className="github-device-code-row">
              <code>{device.user_code}</code>
              <button type="button" onClick={() => void copyCode()}>Copy code</button>
            </div>
            <p className="muted">Complete authorization in the GitHub browser page. Rama is polling GitHub securely in the background.</p>
            <p className="muted">The code expires in about {Math.ceil(device.expires_in / 60)} minutes.</p>
          </div>
        )}
        {notice && <p className="github-notice" role="status">{notice}</p>}
        <div className="github-auth-actions">
          <button className="primary" onClick={() => void connect()} disabled={authBusy}>
            {authBusy ? "Waiting for GitHub authorization…" : device ? "Authorization in progress…" : "Connect GitHub Account"}
          </button>
          {device && <button type="button" onClick={() => setDevice(null)} disabled={authBusy}>Cancel display</button>}
        </div>
        <p className="muted small">
          Requested access: repositories, your account profile and GitHub Actions workflow visibility. GitHub still applies your account and organization permissions.
        </p>
      </section>
    );
  }

  return (
    <div className="github-oauth-workspace">
      <header className="github-oauth-header">
        <div className="github-oauth-user">
          {account.data.avatar_url
            ? <img src={account.data.avatar_url} alt="" className="github-avatar" />
            : <span className="github-avatar-fallback">{account.data.login.slice(0, 1).toUpperCase()}</span>}
          <div>
            <strong>@{account.data.login}</strong>
            <span className="muted small">Connected via macOS Keychain</span>
          </div>
        </div>
        <div className="github-header-actions">
          <button onClick={() => void refresh()}>Refresh</button>
          <button className="primary" onClick={() => setShowCreateRepo((value) => !value)}>+ New Repo</button>
          <button onClick={() => void disconnect()} disabled={authBusy}>Disconnect</button>
        </div>
      </header>

      {notice && <p className="github-notice" role="status">{notice}</p>}

      {showCreateRepo && (
        <form className="github-create-repo" onSubmit={(event) => void createRepository(event)}>
          <div className="github-panel-section-title">
            <h4>Create repository</h4>
            <button type="button" onClick={() => setShowCreateRepo(false)}>Close</button>
          </div>
          <div className="github-form-grid">
            <label className="form-field">
              <span>Repository name</span>
              <input aria-label="New repository name" value={newRepoName} onChange={(event) => setNewRepoName(event.target.value)} maxLength={100} required />
            </label>
            <label className="form-field">
              <span>Description</span>
              <input aria-label="New repository description" value={newRepoDescription} onChange={(event) => setNewRepoDescription(event.target.value)} maxLength={350} />
            </label>
          </div>
          <label className="check-field">
            <input type="checkbox" checked={newRepoPrivate} onChange={(event) => setNewRepoPrivate(event.target.checked)} />
            <span>Private repository</span>
          </label>
          <button className="primary" disabled={!newRepoName.trim()}>Create repository</button>
        </form>
      )}

      <div className="github-oauth-browser">
        <aside className="github-repo-browser">
          <div className="github-panel-section-title">
            <h4>Repositories</h4>
            <span className="badge">{repositories.data?.length ?? 0}</span>
          </div>
          <input
            aria-label="Search repositories"
            className="github-search"
            value={repoQuery}
            onChange={(event) => setRepoQuery(event.target.value)}
            placeholder="Search repositories…"
          />
          <div className="github-filter-row" role="group" aria-label="Repository visibility filter">
            {(["all", "public", "private"] as const).map((filter) => (
              <button key={filter} className={repoFilter === filter ? "active" : ""} onClick={() => setRepoFilter(filter)}>
                {filter[0].toUpperCase() + filter.slice(1)}
              </button>
            ))}
          </div>
          {repositories.isLoading ? (
            <p className="muted">Loading repositories…</p>
          ) : repositories.isError ? (
            <div className="github-inline-error" role="alert">
              <p>Repositories could not be loaded.</p>
              <button onClick={() => void repositories.refetch()}>Retry</button>
            </div>
          ) : filteredRepositories.length === 0 ? (
            <EmptyState>No repositories match this filter.</EmptyState>
          ) : (
            <ul className="github-repo-list">
              {filteredRepositories.map((repository) => (
                <li key={repository.full_name}>
                  <button
                    className={selectedRepository?.full_name === repository.full_name ? "github-repo-item selected" : "github-repo-item"}
                    onClick={() => setSelectedName(repository.full_name)}
                  >
                    <span className="github-repo-item-title">
                      <strong>{repository.name}</strong>
                      <span className={repository.private ? "badge warn" : "badge"}>{repository.private ? "Private" : "Public"}</span>
                    </span>
                    <span className="muted small">{repository.owner}</span>
                    {repository.description && <span className="muted small github-repo-description">{repository.description}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>

        <main className="github-repo-detail">
          {!selectedRepository ? (
            <EmptyState>Select a repository to inspect its cloud resources.</EmptyState>
          ) : (
            <>
              <div className="github-repo-detail-header">
                <div>
                  <h3>{selectedRepository.full_name}</h3>
                  <p className="muted">{selectedRepository.description || "No description"} · Updated {new Date(selectedRepository.updated_at).toLocaleDateString()}</p>
                  <span className="muted small">{selectedRepository.open_issues_count} open issues</span>
                  {repositoryAccess.isLoading && <span className="muted small">Checking your repository permissions…</span>}
                  {repositoryAccess.data && (
                    <span className="muted small">
                      Your access: {repositoryAccess.data.permissions.admin ? "Admin" : repositoryAccess.data.permissions.maintain ? "Maintain" : repositoryAccess.data.permissions.push ? "Write" : repositoryAccess.data.permissions.triage ? "Triage" : repositoryAccess.data.permissions.pull ? "Read" : "Unspecified"}
                      {" · "}
                      {hasRepositoryWrite ? "PR write/merge controls available" : "Read-only for write operations"}
                    </span>
                  )}
                  {repositoryAccess.isError && <span className="muted small">Repository permissions could not be confirmed.</span>}
                </div>
                <div className="github-header-actions">
                  <button onClick={() => void cloneRepository(selectedRepository)}>Clone & Open</button>
                  <button onClick={() => void openExternal(selectedRepository.html_url)}>Open on GitHub</button>
                </div>
              </div>

              <nav className="github-resource-tabs" aria-label="Repository resources">
                {([
                  ["pulls", "Pull Requests"],
                  ["branches", "Branches"],
                  ["issues", "Issues"],
                  ["actions", "Actions Center"],
                  ["review", "Review Studio"],
                ] as const).map(([id, label]) => (
                  <button key={id} className={view === id ? "active" : ""} onClick={() => setView(id)}>{label}</button>
                ))}
              </nav>

              {view === "pulls" && (
                <section className="github-resource-view">
                  <div className="github-panel-section-title">
                    <h4>Pull requests</h4>
                    <select aria-label="Pull request state" value={pullState} onChange={(event) => setPullState(event.target.value as PullState)}>
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                      <option value="all">All</option>
                    </select>
                  </div>
                  {pullRequests.isLoading ? <p className="muted">Loading pull requests…</p> : null}
                  {pullRequests.isError && <div className="github-inline-error" role="alert">Pull requests could not be loaded. <button onClick={() => void pullRequests.refetch()}>Retry</button></div>}
                  {(pullRequests.data ?? []).map((pr) => (
                    <article className="github-resource-card" key={pr.number}>
                      <div className="github-resource-card-main">
                        <strong>#{pr.number} {pr.title}</strong>
                        <span className="muted small">{pr.user.login} · {pr.head.ref} → {pr.base.ref} · {pr.state}{pr.draft ? " · Draft" : ""}</span>
                      </div>
                      <div className="github-resource-card-actions">
                        <button onClick={() => void openExternal(pr.html_url)}>View</button>
                        {pr.state === "open" && !pr.draft && (
                          <>
                            <select
                              aria-label={`Merge method for pull request ${pr.number}`}
                              value={mergeMethods[pr.number] ?? "squash"}
                              onChange={(event) => setMergeMethods((current) => ({ ...current, [pr.number]: event.target.value as MergeMethod }))}
                            >
                              <option value="squash">Squash</option>
                              <option value="merge">Merge</option>
                              <option value="rebase">Rebase</option>
                            </select>
                            <button className="primary" disabled={repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite} onClick={() => void mergePullRequest(pr.number)}>Merge</button>
                          </>
                        )}
                      </div>
                    </article>
                  ))}
                  {!pullRequests.isLoading && !pullRequests.isError && (pullRequests.data ?? []).length === 0 && <EmptyState>No pull requests found.</EmptyState>}

                  <form className="github-create-repo" onSubmit={(event) => void createPullRequest(event)}>
                    <h4>Create pull request</h4>
                    <div className="github-form-grid">
                      <label className="form-field">
                        <span>Title</span>
                        <input aria-label="Pull request title" value={prTitle} onChange={(event) => setPrTitle(event.target.value)} maxLength={256} required />
                      </label>
                      <label className="form-field">
                        <span>Head branch (must exist on GitHub)</span>
                        <input aria-label="Pull request head branch" value={prHead} onChange={(event) => setPrHead(event.target.value)} required />
                      </label>
                      <label className="form-field">
                        <span>Base branch</span>
                        <input aria-label="Pull request base branch" value={prBase || selectedRepository.default_branch || "main"} onChange={(event) => setPrBase(event.target.value)} required />
                      </label>
                    </div>
                    <label className="form-field">
                      <span>Description</span>
                      <textarea aria-label="Pull request description" value={prBody} onChange={(event) => setPrBody(event.target.value)} rows={3} />
                    </label>
                    <label className="check-field">
                      <input type="checkbox" checked={prDraft} onChange={(event) => setPrDraft(event.target.checked)} />
                      <span>Create as draft</span>
                    </label>
                    <button className="primary" disabled={!prTitle.trim() || !prHead.trim() || !(prBase || selectedRepository.default_branch) || repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite}>Create pull request</button>
                  </form>
                </section>
              )}

              {view === "branches" && (
                <section className="github-resource-view">
                  <h4>Remote branches</h4>
                  {branches.isLoading && <p className="muted">Loading branches…</p>}
                  {branches.isError && <div className="github-inline-error" role="alert">Branches could not be loaded. <button onClick={() => void branches.refetch()}>Retry</button></div>}
                  {(branches.data ?? []).map((branch) => (
                    <article className="github-resource-card" key={branch.name}>
                      <div className="github-resource-card-main">
                        <strong>{branch.name}</strong>
                        <span className="muted small mono">{branch.sha.slice(0, 12)}</span>
                      </div>
                      <div className="github-resource-card-actions">
                        {branch.protected && <span className="badge warn">Protected</span>}
                        <button onClick={() => void openExternal(`${selectedRepository.html_url}/tree/${encodeURIComponent(branch.name)}`)}>View</button>
                      </div>
                    </article>
                  ))}
                  {!branches.isLoading && !branches.isError && (branches.data ?? []).length === 0 && <EmptyState>No branches found.</EmptyState>}
                </section>
              )}

              {view === "issues" && (
                <section className="github-resource-view">
                  <div className="github-panel-section-title">
                    <h4>Issues</h4>
                    <select aria-label="Issue state" value={issueState} onChange={(event) => setIssueState(event.target.value as typeof issueState)}>
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                      <option value="all">All</option>
                    </select>
                  </div>
                  {issues.isLoading && <p className="muted">Loading issues…</p>}
                  {issues.isError && <div className="github-inline-error" role="alert">Issues could not be loaded. <button onClick={() => void issues.refetch()}>Retry</button></div>}
                  {(issues.data ?? []).map((issue) => (
                    <article className="github-resource-card" key={issue.number}>
                      <div className="github-resource-card-main">
                        <div className="github-panel-section-title">
                          <strong>#{issue.number} {issue.title}</strong>
                          <span className={issue.state === "open" ? "badge ok" : "badge"}>{issue.state}</span>
                        </div>
                        <span className="muted small">{issue.user.login} · {new Date(issue.created_at).toLocaleDateString()}</span>
                        <div className="github-label-row">
                          {issue.labels.map((label) => <span className="github-label" key={label.name} style={{ borderColor: `#${label.color}` }}>{label.name}</span>)}
                        </div>
                      </div>
                      <div className="github-resource-card-actions">
                        <button onClick={() => void openExternal(issue.html_url)}>View</button>
                        <button
                          disabled={repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite}
                          onClick={() => void updateIssueState(issue)}
                        >
                          {issue.state === "open" ? "Close" : "Reopen"}
                        </button>
                      </div>
                    </article>
                  ))}
                  {!issues.isLoading && !issues.isError && (issues.data ?? []).length === 0 && (
                    <EmptyState>
                      {issueState === "all" ? "No issues found." : `No ${issueState} issues.`}
                    </EmptyState>
                  )}

                  <form className="github-create-repo" onSubmit={(event) => void createIssue(event)}>
                    <h4>Create issue</h4>
                    <label className="form-field">
                      <span>Labels (comma-separated, optional)</span>
                      <input
                        aria-label="Issue labels"
                        value={issueLabels}
                        onChange={(event) => setIssueLabels(event.target.value)}
                        maxLength={1000}
                        placeholder="bug, enhancement"
                      />
                    </label>
                    <label className="form-field">
                      <span>Issue title</span>
                      <input
                        aria-label="Issue title"
                        value={issueTitle}
                        onChange={(event) => setIssueTitle(event.target.value)}
                        maxLength={256}
                        required
                      />
                    </label>
                    <label className="form-field">
                      <span>Description</span>
                      <textarea
                        aria-label="Issue description"
                        value={issueBody}
                        onChange={(event) => setIssueBody(event.target.value)}
                        rows={3}
                        maxLength={65536}
                      />
                    </label>
                    <button
                      className="primary"
                      disabled={!issueTitle.trim() || repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite || issueLabels.split(",").filter((label) => label.trim()).length > 20 || issueLabels.split(",").some((label) => label.trim().length > 50)}
                    >Create issue</button>
                  </form>
                </section>
              )}

              {view === "actions" && <GitHubActionsCenter
                owner={owner}
                repo={repoName}
                defaultBranch={selectedRepository.default_branch ?? "main"}
              />}
              {view === "review" && <GitHubReviewStudio
                owner={owner}
                repo={repoName}
                pullRequests={pullRequests.data ?? []}
                isLoading={pullRequests.isLoading}
                isError={pullRequests.isError}
                onRetry={() => void pullRequests.refetch()}
              />}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
