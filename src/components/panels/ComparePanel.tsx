import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useBranches, useTags, repoKey } from "../../hooks/useRepository";
import { commitLog, compareRefs } from "../../services/git-api/history";
import { cherryPickCommits } from "../../services/git-api/commits";
import { useSelectionStore } from "../../stores/selectionStore";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { DiffViewer } from "../diff/DiffViewer";
import { EmptyState } from "../common/EmptyState";

export function ComparePanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const branches = useBranches(repo);
  const tags = useTags(repo);
  const [left, setLeft] = useState("HEAD");
  const [right, setRight] = useState("");
  const [queued, setQueued] = useState<string[]>([]);
  const run = useCommand();
  const confirm = useDestructiveAction();

  const refs = useMemo(() => {
    const values = [
      { value: "HEAD", label: "HEAD (current)" },
      ...(branches.data ?? []).map((branch) => ({
        value: branch.full_name,
        label: `${branch.is_remote ? "Remote" : "Branch"} · ${branch.name}${branch.is_current ? " (current)" : ""}`,
      })),
      ...(tags.data ?? []).map((tag) => ({ value: `refs/tags/${tag.name}`, label: `Tag · ${tag.name}` })),
    ];
    return [...new Map(values.map((item) => [item.value, item])).values()];
  }, [branches.data, tags.data]);

  const currentOid = branches.data?.find((branch) => branch.is_current)?.oid;
  const distinctBranch = branches.data?.find(
    (branch) => !branch.is_current && branch.oid !== currentOid,
  );
  const distinctTag = tags.data?.find((tag) => tag.oid !== currentOid);
  const fallback =
    distinctBranch?.full_name ??
    (distinctTag ? `refs/tags/${distinctTag.name}` : undefined) ??
    branches.data?.find((branch) => branch.oid !== currentOid)?.full_name ??
    "";

  useEffect(() => {
    if (!right && fallback) setRight(fallback);
  }, [right, fallback]);
  useEffect(() => { setQueued([]); }, [left, right]);

  const comparison = useQuery({
    queryKey: repoKey(repo ?? "", "compare", left, right),
    queryFn: () => compareRefs(repo!, left, right),
    enabled: Boolean(repo && left && right && left !== right),
    staleTime: 5_000,
  });

  const rightOnly = useQuery({
    queryKey: repoKey(repo ?? "", "compare-commits", left, right),
    queryFn: () => commitLog({ repo: repo!, limit: 100, skip: 0, rev: `${left}..${right}`, signatures: false }),
    enabled: Boolean(repo && left && right && left !== right),
    staleTime: 5_000,
  });

  const orderedQueue = (rightOnly.data ?? [])
    .filter((commit) => queued.includes(commit.sha))
    .reverse()
    .map((commit) => commit.sha);

  const applyQueue = () => confirm({
    title: `Cherry-pick ${orderedQueue.length} commits from compare reference?`,
    description: "The selected commits are applied oldest first to the currently checked-out branch. If Git reports a conflict, the operation pauses and can be resolved or aborted using the normal conflict tools.",
    confirmLabel: "Cherry-pick selected commits",
    onConfirm: async () => {
      await run(() => cherryPickCommits(repo!, orderedQueue));
      setQueued([]);
    },
  });

  if (!repo) return null;
  return (
    <div className="compare-workspace panel">
      <div className="compare-toolbar">
        <div className="compare-reference">
          <label htmlFor="compare-left">Base reference</label>
          <input id="compare-left" list="compare-reference-options" value={left}
            onChange={(event) => setLeft(event.target.value)} placeholder="Branch, tag or commit SHA…" />
        </div>
        <span className="compare-arrow" aria-hidden="true">→</span>
        <div className="compare-reference">
          <label htmlFor="compare-right">Compare against</label>
          <input id="compare-right" list="compare-reference-options" value={right}
            onChange={(event) => setRight(event.target.value)} placeholder="Branch, tag or commit SHA…" />
          <datalist id="compare-reference-options">
            {refs.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </datalist>
        </div>
        <span className="muted compare-hint">Type a branch, tag or commit SHA. Diff direction: base → compare; queue applies compare-only commits to the checked-out branch.</span>
      </div>
      {left === right && right && <EmptyState>Choose two different references.</EmptyState>}
      {comparison.isLoading && <EmptyState>Comparing references…</EmptyState>}
      {comparison.error && <EmptyState>Could not compare these references. Refresh repository refs and try again.</EmptyState>}
      {comparison.data && <>
        <div className="compare-summary">
          <span className="badge">{comparison.data.files.length} changed files</span>
          <span className="badge">{comparison.data.left_only} commits only in base</span>
          <span className="badge">{comparison.data.right_only} commits only in compare</span>
          {comparison.data.merge_base
            ? <span className="muted mono">Merge base {comparison.data.merge_base.slice(0, 10)}</span>
            : <span className="badge warn">Unrelated histories</span>}
          <details className="compare-commit-queue">
            <summary>Compare-only commits ({rightOnly.data?.length ?? "…" })</summary>
            {rightOnly.isLoading && <p className="muted">Loading commits unique to the compare reference…</p>}
            {rightOnly.error && <p className="muted">Could not load compare-only commits.</p>}
            {rightOnly.data && rightOnly.data.length > 100 && <p className="muted">Showing the most recent 100 commits. Use History filters for larger ranges.</p>}
            {rightOnly.data?.length === 0 && <p className="muted">No commits exist only in this compare reference.</p>}
            {rightOnly.data?.map((commit) => (
              <label className="compare-commit-row" key={commit.sha}>
                <input type="checkbox" checked={queued.includes(commit.sha)} disabled={!queued.includes(commit.sha) && queued.length >= 64}
                  onChange={(event) => setQueued((previous) => event.target.checked
                    ? previous.length < 64 ? [...previous, commit.sha] : previous
                    : previous.filter((sha) => sha !== commit.sha))} />
                <span className="mono muted">{commit.short_sha}</span>
                <span className="compare-commit-subject">{commit.subject}</span>
                <span className="muted">{commit.author_name}</span>
              </label>
            ))}
            {queued.length > 0 && <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <button className="primary" onClick={applyQueue}>Cherry-pick {queued.length} selected</button>
              <button onClick={() => setQueued([])}>Clear</button>
              <span className="muted">Queue is applied oldest first; maximum 64 commits.</span>
            </div>}
          </details>
        </div>
        {comparison.data.files.length === 0
          ? <EmptyState>No file differences between these references.</EmptyState>
          : <div className="compare-diff"><DiffViewer files={comparison.data.files} /></div>}
      </>}
      {!comparison.isLoading && !comparison.data && !comparison.error && !right && (
        <EmptyState>Select a second branch, tag or commit reference to compare.</EmptyState>
      )}
    </div>
  );
}
