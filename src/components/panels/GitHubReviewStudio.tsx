
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-shell";
import { useCommand } from "../../hooks/useCommand";
import * as gh from "../../services/git-api/github";
import type { OAuthGitHubPullRequest, OAuthGitHubInlineReviewComment } from "../../types/github";

type Props = {
  owner: string;
  repo: string;
  pullRequests: OAuthGitHubPullRequest[];
  isLoading: boolean;
  isError: boolean;
  onRetry: () => void;
};

export function GitHubReviewStudio({ owner, repo, pullRequests, isLoading, isError, onRetry }: Props) {
  const run = useCommand();
  const client = useQueryClient();
  const [selected, setSelected] = useState(0);
  const [event, setEvent] = useState<"COMMENT" | "APPROVE" | "REQUEST_CHANGES">("COMMENT");
  const [body, setBody] = useState("");
  const [file, setFile] = useState("");
  const [line, setLine] = useState("");
  const [startLine, setStartLine] = useState("");
  const [inlineBody, setInlineBody] = useState("");
  const [side, setSide] = useState<"LEFT" | "RIGHT">("RIGHT");
  const [reviewers, setReviewers] = useState("");
  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [notice, setNotice] = useState<string | null>(null);

  const selectedPr = useMemo(
    () => pullRequests.find((pr) => pr.number === selected) ?? pullRequests[0] ?? null,
    [pullRequests, selected],
  );
  useEffect(() => {
    if (selectedPr && selected !== selectedPr.number) setSelected(selectedPr.number);
  }, [selectedPr, selected]);

  const key = ["github", "review-studio", owner, repo, selectedPr?.number ?? 0] as const;
  const repositoryAccess = useQuery({
    queryKey: ["github", "oauth", "repository-access", `${owner}/${repo}`],
    queryFn: () => gh.githubRepositoryAccess(owner, repo),
    enabled: Boolean(owner && repo),
    retry: false,
    staleTime: 30_000,
  });
  const hasRepositoryWrite = Boolean(repositoryAccess.data?.permissions.push || repositoryAccess.data?.permissions.maintain || repositoryAccess.data?.permissions.admin);
  const files = useQuery({
    queryKey: [...key, "files"],
    queryFn: () => gh.githubPrFiles(owner, repo, selectedPr!.number),
    enabled: Boolean(selectedPr),
    retry: false,
  });
  const reviews = useQuery({
    queryKey: [...key, "reviews"],
    queryFn: () => gh.githubPrReviews(owner, repo, selectedPr!.number),
    enabled: Boolean(selectedPr),
    retry: false,
  });
  const comments = useQuery({
    queryKey: [...key, "comments"],
    queryFn: () => gh.githubPrReviewComments(owner, repo, selectedPr!.number),
    enabled: Boolean(selectedPr),
    retry: false,
  });
  const threads = useQuery({
    queryKey: [...key, "threads"],
    queryFn: () => gh.githubPrReviewThreads(owner, repo, selectedPr!.number),
    enabled: Boolean(selectedPr),
    retry: false,
  });

  useEffect(() => {
    if (!files.data?.length) return;
    if (!files.data.some((item) => item.filename === file)) setFile(files.data[0].filename);
  }, [files.data, file]);

  const submit = async () => {
    if (!selectedPr) return;
    if (!repositoryAccess.data || !hasRepositoryWrite) {
      setNotice("Your GitHub account has read-only access to this repository and cannot submit reviews.");
      return;
    }
    const endLine = Number(line);
    const rangeStart = Number(startLine);
    const hasRange = startLine.trim().length > 0;
    if (inlineBody.trim() && (
      !file
      || !Number.isInteger(endLine)
      || endLine < 1
      || (hasRange && (
        !Number.isInteger(rangeStart)
        || rangeStart < 1
        || rangeStart > endLine
      ))
    )) {
      setNotice("Choose a valid end line and, for a multi-line comment, a start line no greater than the end line.");
      return;
    }
    const inline: OAuthGitHubInlineReviewComment[] = inlineBody.trim()
      ? [{
          path: file,
          line: endLine,
          side,
          ...(hasRange ? { start_line: rangeStart, start_side: side } : {}),
          body: inlineBody.trim(),
        }]
      : [];
    if (event === "REQUEST_CHANGES" && !body.trim()) {
      setNotice("Add a review summary when requesting changes.");
      return;
    }
    const result = await run(() => gh.githubSubmitPrReview(
      owner, repo, selectedPr.number, event, body.trim(), inline,
    ));
    if (result) {
      setBody("");
      setInlineBody("");
      setLine("");
      setStartLine("");
      setNotice(`Review ${event.toLowerCase().replace("_", " ")} submitted for #${selectedPr.number}.`);
      await Promise.all([
        client.invalidateQueries({ queryKey: [...key, "reviews"] }),
        client.invalidateQueries({ queryKey: [...key, "comments"] }),
        client.invalidateQueries({ queryKey: ["github", "oauth", "pulls", `${owner}/${repo}`] }),
      ]);
    }
  };

  const replyToComment = async (commentId: number) => {
    if (!selectedPr) return;
    if (!repositoryAccess.data || !hasRepositoryWrite) {
      setNotice("Your GitHub account does not have permission to reply to review comments.");
      return;
    }
    const text = (replyDrafts[commentId] ?? "").trim();
    if (!text) return;
    const result = await run(() => gh.githubReplyPrComment(owner, repo, selectedPr.number, commentId, text));
    if (result) {
      setReplyDrafts((current) => ({ ...current, [commentId]: "" }));
      setNotice("Reply posted to the review thread.");
      await client.invalidateQueries({ queryKey: [...key, "comments"] });
    }
  };

  const setThreadResolved = async (threadId: string, resolved: boolean) => {
    if (!repositoryAccess.data || !hasRepositoryWrite) {
      setNotice("Your GitHub account does not have permission to change review-thread resolution.");
      return;
    }
    const result = await run(() => gh.githubSetPrReviewThreadResolved(threadId, resolved));
    if (result) {
      setNotice(result.is_resolved ? "Review thread resolved." : "Review thread reopened.");
      await Promise.all([
        client.invalidateQueries({ queryKey: [...key, "threads"] }),
        client.invalidateQueries({ queryKey: [...key, "comments"] }),
      ]);
    }
  };

  const requestReviewers = async () => {
    if (!repositoryAccess.data || !hasRepositoryWrite) {
      setNotice("Your GitHub account does not have permission to request reviewers in this repository.");
      return;
    }
    if (!selectedPr) return;
    const names = reviewers.split(",").map((value) => value.trim()).filter(Boolean);
    if (!names.length) return;
    const result = await run(async () => {
      await gh.githubRequestPrReviewers(owner, repo, selectedPr.number, names);
      return true;
    });
    if (result) {
      setReviewers("");
      setNotice("Reviewers requested.");
      await client.invalidateQueries({ queryKey: [...key, "reviews"] });
    }
  };

  if (isLoading) return <section className="github-resource-view"><h4>Pull Request Review Studio</h4><p className="muted">Loading pull requests…</p></section>;
  if (isError) return <section className="github-resource-view"><h4>Pull Request Review Studio</h4><p className="github-inline-error" role="alert">Pull requests could not be loaded. <button onClick={onRetry}>Retry</button></p></section>;
  if (!pullRequests.length) {
    return <section className="github-resource-view"><h4>Pull Request Review Studio</h4><p className="muted">No pull requests are currently available for review. Open or create a pull request first.</p></section>;
  }

  return (
    <section className="github-resource-view github-review-studio">
      <div className="github-panel-section-title">
        <div><h4>Pull Request Review Studio</h4><p className="muted small">Review changed files, inspect discussion and submit formal reviews.</p>
          {repositoryAccess.data && <p className="muted small">Repository access: {hasRepositoryWrite ? "Write-enabled" : "Read-only"}</p>}
        </div>
        <select aria-label="Select pull request" value={selectedPr?.number ?? ""} onChange={(e) => setSelected(Number(e.target.value))}>
          {pullRequests.map((pr) => <option key={pr.number} value={pr.number}>#{pr.number} · {pr.title}</option>)}
        </select>
      </div>
      {selectedPr && (
        <>
          <article className="github-resource-card">
            <div className="github-resource-card-main">
              <strong>#{selectedPr.number} {selectedPr.title}</strong>
              <span className="muted small">{selectedPr.head.ref} → {selectedPr.base.ref} · {selectedPr.user.login}</span>
              {selectedPr.body && <p>{selectedPr.body}</p>}
            </div>
            <div className="github-resource-card-actions">
              <span className={selectedPr.draft ? "badge" : "badge ok"}>{selectedPr.draft ? "Draft" : "Ready for review"}</span>
              <button onClick={() => void open(selectedPr.html_url)}>Open PR</button>
            </div>
          </article>

          <div className="github-review-grid">
            <section className="github-review-column">
              <div className="github-panel-section-title"><h4>Changed files</h4><span className="badge">{files.data?.length ?? 0}</span></div>
              {files.isLoading && <p className="muted">Loading pull request files…</p>}
              {files.isError && <p className="github-inline-error" role="alert">Could not load changed files. <button onClick={() => void files.refetch()}>Retry</button></p>}
              {(files.data ?? []).map((item) => (
                <details className="github-review-file" key={item.filename} open={item.filename === file}>
                  <summary onClick={() => setFile(item.filename)}>
                    <strong>{item.filename}</strong>
                    <span className="muted small">{item.status} · +{item.additions} / -{item.deletions}</span>
                  </summary>
                  <pre>{item.patch ?? "GitHub did not provide a text patch for this file (it may be binary or too large)."}</pre>
                </details>
              ))}
              <div className="management-card">
                <h4>Review history</h4>
                {reviews.isLoading && <p className="muted">Loading reviews…</p>}
                {(reviews.data ?? []).map((review) => (
                  <article className="github-review-history-item" key={review.id}>
                    <div><strong>{review.user.login}</strong> <span className="badge">{review.state}</span></div>
                    {review.body && <p>{review.body}</p>}
                    <span className="muted small">{review.submitted_at ? new Date(review.submitted_at).toLocaleString() : "Pending"}</span>
                  </article>
                ))}
                {reviews.data?.length === 0 && <p className="muted">No submitted reviews yet.</p>}
              </div>
              <div className="management-card">
                <div className="github-panel-section-title">
                  <h4>Review threads</h4>
                  <span className="badge">{threads.data?.length ?? 0}</span>
                </div>
                {threads.isLoading && <p className="muted">Loading review threads…</p>}
                {threads.isError && <p className="github-inline-error" role="alert">Review threads could not be loaded. <button onClick={() => void threads.refetch()}>Retry</button></p>}
                {(threads.data ?? []).map((thread) => (
                  <article className="github-review-history-item github-review-thread" key={thread.id}>
                    <div className="github-panel-section-title">
                      <strong>{thread.path}:{thread.line ?? thread.start_line ?? "outdated"}</strong>
                      <div className="github-review-thread-state">
                        {thread.is_outdated && <span className="badge warn">Outdated</span>}
                        <span className={thread.is_resolved ? "badge ok" : "badge warn"}>{thread.is_resolved ? "Resolved" : "Unresolved"}</span>
                      </div>
                    </div>
                    {thread.comments.map((threadComment) => (
                      <div className="github-review-thread-comment" key={threadComment.id}>
                        <strong>{threadComment.author_login ?? "GitHub user"}</strong>
                        {threadComment.created_at && <span className="muted small"> · {new Date(threadComment.created_at).toLocaleString()}</span>}
                        <p>{threadComment.body}</p>
                        {threadComment.url && <button onClick={() => void open(threadComment.url!)}>Open comment</button>}
                      </div>
                    ))}
                    <button
                      disabled={repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite}
                      onClick={() => void setThreadResolved(thread.id, !thread.is_resolved)}
                    >
                      {thread.is_resolved ? "Reopen thread" : "Resolve thread"}
                    </button>
                  </article>
                ))}
                {threads.data?.length === 0 && <p className="muted">No inline review threads on this pull request.</p>}
              </div>
              <div className="management-card">
                <h4>Inline discussion</h4>
                {comments.isLoading && <p className="muted">Loading comments…</p>}
                {(comments.data ?? []).map((comment) => (
                  <article className="github-review-history-item" key={comment.id}>
                    <strong>{comment.user.login} · {comment.path}:{comment.line ?? comment.original_line ?? "outdated"}</strong>
                    <p>{comment.body}</p>
                    <button onClick={() => void open(comment.html_url)}>Open thread</button>
                    {!comment.in_reply_to_id && (
                      <div className="form-row">
                        <input aria-label={`Reply to comment by ${comment.user.login}`}
                          value={replyDrafts[comment.id] ?? ""}
                          onChange={(event) => setReplyDrafts((current) => ({ ...current, [comment.id]: event.target.value }))}
                          maxLength={16000} placeholder="Reply to this review comment…" />
                        <button disabled={!(replyDrafts[comment.id] ?? "").trim() || repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite} onClick={() => void replyToComment(comment.id)}>Reply</button>
                      </div>
                    )}
                    {comment.in_reply_to_id && <span className="muted small">Reply in thread · GitHub does not support replying to replies through this endpoint.</span>}
                  </article>
                ))}
                {comments.data?.length === 0 && <p className="muted">No inline comments yet.</p>}
              </div>
            </section>

            <section className="github-review-column">
              <div className="management-card">
                <h4>Submit review</h4>
                <label className="form-field"><span>Review decision</span>
                  <select value={event} onChange={(e) => setEvent(e.target.value as typeof event)}>
                    <option value="COMMENT">Comment</option>
                    <option value="APPROVE">Approve</option>
                    <option value="REQUEST_CHANGES">Request changes</option>
                  </select>
                </label>
                <label className="form-field"><span>Summary</span>
                  <textarea rows={5} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Share your overall review…" />
                </label>
                <div className="github-panel-section-title"><h4>One inline comment</h4><span className="muted small">Optional</span></div>
                <label className="form-field"><span>Changed file</span>
                  <select value={file} onChange={(e) => setFile(e.target.value)}>
                    {(files.data ?? []).map((item) => <option key={item.filename} value={item.filename}>{item.filename}</option>)}
                  </select>
                </label>
                <div className="form-row">
                  <label className="form-field"><span>End line</span><input type="number" min="1" value={line} onChange={(e) => setLine(e.target.value)} /></label>
                  <label className="form-field"><span>Diff side</span><select value={side} onChange={(e) => setSide(e.target.value as typeof side)}><option value="RIGHT">New (RIGHT)</option><option value="LEFT">Old (LEFT)</option></select></label>
                </div>
                <label className="form-field"><span>Start line (optional)</span>
                  <input type="number" min="1" max={line && Number(line) > 0 ? Number(line) : undefined} value={startLine} onChange={(e) => setStartLine(e.target.value)} />
                  <span className="muted small">Leave blank for a single-line comment, or set an earlier line to comment on a range.</span>
                </label>
                <label className="form-field"><span>Inline comment</span><textarea rows={3} value={inlineBody} onChange={(e) => setInlineBody(e.target.value)} placeholder="Comment on the selected diff line…" /></label>
                {inlineBody.trim() && (!file || Number(line) < 1) && <p className="muted small">Choose a changed file and a valid line number to attach the inline comment.</p>}
                <button className="primary" disabled={repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite || (event === "REQUEST_CHANGES" && !body.trim()) || (Boolean(inlineBody.trim()) && (!file || !Number.isInteger(Number(line)) || Number(line) < 1 || (startLine.trim().length > 0 && (!Number.isInteger(Number(startLine)) || Number(startLine) < 1 || Number(startLine) > Number(line)))))} onClick={() => void submit()}>Submit review</button>
              </div>
              <div className="management-card">
                <h4>Request reviewers</h4>
                <label className="form-field"><span>GitHub usernames</span><input value={reviewers} onChange={(e) => setReviewers(e.target.value)} placeholder="octocat, teammate" /></label>
                <button disabled={!reviewers.trim() || repositoryAccess.isLoading || !repositoryAccess.data || !hasRepositoryWrite} onClick={() => void requestReviewers()}>Request review</button>
              </div>
            </section>
          </div>
        </>
      )}
      {notice && <p className="github-notice" role="status">{notice}</p>}
    </section>
  );
}
