import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as gh from "../../services/git-api/github";
import { useCommand } from "../../hooks/useCommand";
import { EmptyState } from "../common/EmptyState";
import type { DeviceCode, SignInStatus } from "../../types/github";

type View = "issues" | "pulls";
type Filter = "open" | "closed" | "all";

export function GitHubPanel() {
  const run = useCommand();
  const queryClient = useQueryClient();
  const [device, setDevice] = useState<DeviceCode | null>(null);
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
    staleTime: 30_000,
  });
  const repositories = useQuery({
    queryKey: ["github", "repositories"],
    queryFn: gh.githubRepositories,
    enabled: Boolean(account.data),
    staleTime: 60_000,
  });

  const repository = useMemo(() => {
    const selectedRepo = repositories.data?.find((item) => item.full_name === selected);
    return selectedRepo ?? repositories.data?.[0] ?? null;
  }, [repositories.data, selected]);

  useEffect(() => {
    if (!repository) return;
    setPrBase(repository.default_branch ?? "");
  }, [repository?.full_name, repository?.default_branch]);

  const issues = useQuery({
    queryKey: ["github", "issues", repository?.full_name ?? "", filter],
    queryFn: () => gh.githubIssues(repository!.full_name, filter),
    enabled: Boolean(repository && view === "issues"),
    staleTime: 20_000,
  });
  const pulls = useQuery({
    queryKey: ["github", "pull-requests", repository?.full_name ?? "", filter],
    queryFn: () => gh.githubPullRequests(repository!.full_name, filter),
    enabled: Boolean(repository && view === "pulls"),
    staleTime: 20_000,
  });

  useEffect(() => {
    if (!device) return;
    let cancelled = false;
    let timer: number | undefined;
    let delay = Math.max(device.interval, 5) * 1000;
    const tick = async () => {
      const result: SignInStatus | undefined = await run(() => gh.signInPoll(device.device_code));
      if (cancelled) return;
      if (!result) {
        delay = Math.min(delay * 2, 30_000);
        timer = window.setTimeout(tick, delay);
        return;
      }
      if (result.status === "signed_in") {
        setDevice(null);
        setMessage("GitHub sign-in completed.");
        void queryClient.invalidateQueries({ queryKey: ["github"] });
        return;
      }
      if (result.status === "slow_down") delay = result.interval * 1000;
      if (result.status === "expired" || result.status === "denied") {
        setDevice(null);
        setMessage(result.status === "expired" ? "The device code expired. Start again." : "GitHub authorization was denied.");
        return;
      }
      timer = window.setTimeout(tick, delay);
    };
    timer = window.setTimeout(tick, delay);
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [device, run, queryClient]);

  const signIn = async () => {
    setMessage(null);
    const started = await run(gh.signInStart);
    if (started) setDevice(started);
  };
  const signOut = async () => {
    await run(gh.signOut);
    setDevice(null);
    setSelected("");
    void queryClient.invalidateQueries({ queryKey: ["github"] });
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
  const createPull = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!repository || !prTitle.trim() || !prHead.trim() || !prBase.trim()) return;
    const created = await run(() => gh.githubCreatePullRequest(
      repository.full_name, prTitle.trim(), prHead.trim(), prBase.trim(), prBody, draft,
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

  if (account.isLoading) return <EmptyState>Checking GitHub sign-in…</EmptyState>;
  if (!account.data) {
    return (
      <section className="management-section github-workspace">
        <div className="management-section-heading"><div><h3>GitHub collaboration</h3><p className="muted">Browse repositories, issues and pull requests, and create new collaboration work items.</p></div></div>
        <div className="github-connect-panel">
          <h4>Connect your GitHub account</h4>
          <p>GitHub is optional. Sign in using the secure device flow; the token stays in the operating-system keychain.</p>
          {message && <p className="muted" role="status">{message}</p>}
          {device ? <>
            <p>Open this address in your browser and enter the code: <code className="mono">{device.verification_uri}</code></p>
            <strong className="github-device-code">{device.user_code}</strong>
            <p className="muted">Waiting for approval from GitHub…</p>
            <button onClick={() => setDevice(null)}>Cancel sign-in</button>
          </> : <button className="primary" onClick={() => void signIn()}>Sign in with GitHub</button>}
          <p className="muted">The GitHub App must be configured with repository metadata read access, and Issues and Pull Requests read/write permissions. Organization approval may be required.</p>
        </div>
      </section>
    );
  }

  return (
    <section className="management-section github-workspace">
      <div className="management-section-heading">
        <div><h3>GitHub collaboration</h3><p className="muted">Signed in as <strong>{account.data.login}</strong>. Browse and create issues and pull requests.</p></div>
        <button onClick={() => void signOut()}>Sign out</button>
      </div>
      {message && <p role="status" className="muted">{message}</p>}
      {repositories.isLoading && <p className="muted">Loading repositories…</p>}
      {repositories.error && <EmptyState>Could not list repositories. Confirm that the GitHub App has repository metadata read permission and that your account has granted access.</EmptyState>}
      {repositories.data && <>
        <div className="github-repository-picker">
          <label>Repository
            <select value={repository?.full_name ?? ""} onChange={(event) => setSelected(event.target.value)}>
              {repositories.data.map((item) => <option key={item.full_name} value={item.full_name}>{item.full_name}{item.private ? " · private" : ""}</option>)}
            </select>
          </label>
          {repository && <a href={repository.html_url} target="_blank" rel="noreferrer">Open on GitHub ↗</a>}
        </div>
        {repositories.data.length === 100 && <p className="muted">Showing the 100 most recently updated repositories. The API list is capped to keep the workspace responsive.</p>}
        {!repository && <EmptyState>No accessible repositories were returned for this account.</EmptyState>}
        {repository && <>
          <p className="muted github-list-limit">Showing up to 100 most recently updated items for this filter.</p>
          <div className="github-view-tabs">
            <button aria-pressed={view === "issues"} onClick={() => setView("issues")}>Issues</button>
            <button aria-pressed={view === "pulls"} onClick={() => setView("pulls")}>Pull requests</button>
            <label>State<select value={filter} onChange={(event) => setFilter(event.target.value as Filter)}>
              <option value="open">Open</option><option value="closed">Closed</option><option value="all">All</option>
            </select></label>
          </div>
          {view === "issues" ? <>
            <form className="management-form github-create-form" onSubmit={(event) => void createIssue(event)}>
              <label>New issue title<input value={issueTitle} onChange={(event) => setIssueTitle(event.target.value)} placeholder="Describe the issue" /></label>
              <label className="github-wide-field">Description<textarea value={issueBody} onChange={(event) => setIssueBody(event.target.value)} rows={3} placeholder="Context, expected behaviour and reproduction steps" /></label>
              <button className="primary" disabled={!issueTitle.trim()}>Create issue</button>
            </form>
            {issues.isLoading && <p className="muted">Loading issues…</p>}
            {issues.error && <EmptyState>Could not load issues. Check the app's Issues read permission.</EmptyState>}
            {issues.data?.length === 0 && <EmptyState>No issues match this filter.</EmptyState>}
            <div className="github-record-list">
              {issues.data?.map((issue) => <article key={issue.number} className="github-record">
                <div className="github-record-main"><strong>#{issue.number} · {issue.title}</strong><span className="muted">by {issue.user.login} · {issue.state}</span>
                  {issue.labels.length > 0 && <div className="row">{issue.labels.map((label) => <span className="badge" key={label.name}>{label.name}</span>)}</div>}
                </div>
                <a href={issue.html_url} target="_blank" rel="noreferrer">View ↗</a>
              </article>)}
            </div>
          </> : <>
            <form className="management-form github-create-form" onSubmit={(event) => void createPull(event)}>
              <label>Pull request title<input value={prTitle} onChange={(event) => setPrTitle(event.target.value)} placeholder="Summarize the proposed change" /></label>
              <label>Head branch<input value={prHead} onChange={(event) => setPrHead(event.target.value)} placeholder="feature/branch-name or owner:branch" /></label>
              <label>Base branch<input value={prBase} onChange={(event) => setPrBase(event.target.value)} placeholder={repository.default_branch ?? "Enter the target branch"} /></label>
              <label className="github-wide-field">Description<textarea value={prBody} onChange={(event) => setPrBody(event.target.value)} rows={3} placeholder="Explain the change, tests and risks" /></label>
              <label className="check-field"><input type="checkbox" checked={draft} onChange={(event) => setDraft(event.target.checked)} /> Create as draft</label>
              <button className="primary" disabled={!prTitle.trim() || !prHead.trim() || !prBase.trim() || prHead.trim() === prBase.trim()}>Create pull request</button>
              <p className="muted github-form-note">The head branch must already exist on GitHub. Push your branch before opening a pull request.</p>
            </form>
            {pulls.isLoading && <p className="muted">Loading pull requests…</p>}
            {pulls.error && <EmptyState>Could not load pull requests. Check the app's Pull Requests read permission.</EmptyState>}
            {pulls.data?.length === 0 && <EmptyState>No pull requests match this filter.</EmptyState>}
            <div className="github-record-list">
              {pulls.data?.map((pull) => <article key={pull.number} className="github-record">
                <div className="github-record-main"><strong>#{pull.number} · {pull.title}</strong><span className="muted">by {pull.user.login} · {pull.head.ref} → {pull.base.ref}</span>
                  <div className="row">{pull.draft && <span className="badge">Draft</span>}{pull.merged && <span className="badge ok">Merged</span>}<span className="muted">{pull.state}</span></div>
                </div>
                <a href={pull.html_url} target="_blank" rel="noreferrer">View ↗</a>
              </article>)}
            </div>
          </>}
        </>}
      </>}
    </section>
  );
}
