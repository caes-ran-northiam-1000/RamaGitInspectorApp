import { useEffect, useMemo, useState, useCallback, useRef } from "react";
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
  const [expandedFiles, setExpandedFiles] = useState<Set<string>>(new Set());
  const [expandedHunks, setExpandedHunks] = useState<Set<string>>(new Set());
  const [showCommits, setShowCommits] = useState(false);
  const [wordDiffEnabled, setWordDiffEnabled] = useState(true);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const abortControllerRef = useRef<AbortController | null>(null);

  // Memoize refs to avoid re-computation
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
  
  useEffect(() => { 
    setQueued([]); 
    // Don't reset expansions when refs change - let the comparison data effect handle it
  }, [left, right]);

  // Abort previous comparison when refs change
  useEffect(() => {
    const controller = new AbortController();
    abortControllerRef.current = controller;
    return () => {
      controller.abort();
    };
  }, [left, right]);

  const comparison = useQuery({
    queryKey: repoKey(repo ?? "", "compare", left, right),
    queryFn: async () => {
      const controller = abortControllerRef.current;
      if (!controller) throw new Error("Abort controller not initialized");
      return compareRefs(repo!, left, right, controller.signal);
    },
    enabled: Boolean(repo && left && right && left !== right),
    staleTime: 30_000,
    gcTime: 5 * 60 * 1000, // 5 minutes
  });

  // Auto-expand all files and hunks when comparison loads
  useEffect(() => {
    if (comparison.data) {
      const totalLines = comparison.data.files.reduce((sum, f) =>
        sum + f.hunks.reduce((hSum, h) => hSum + h.lines.length, 0), 0);
      if (totalLines > 5000) {
        // Don't auto-expand large diffs for performance
        return;
      }
      setExpandedFiles(new Set(comparison.data.files.map(f => f.path)));
      const allHunks = new Set<string>();
      comparison.data.files.forEach(file => {
        file.hunks.forEach(hunk => {
          allHunks.add(`${file.path}:${hunk.index}`);
        });
      });
      setExpandedHunks(allHunks);
    }
  }, [comparison.data]);

  const rightOnly = useQuery({
    queryKey: repoKey(repo ?? "", "compare-commits", left, right),
    queryFn: () => commitLog({ repo: repo!, limit: 100, skip: 0, rev: `${left}..${right}`, signatures: false }),
    enabled: Boolean(repo && left && right && left !== right && showCommits),
    staleTime: 30_000,
    gcTime: 5 * 60 * 1000,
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

  const toggleFileExpansion = useCallback((path: string) => {
    setExpandedFiles((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const toggleHunkExpansion = useCallback((path: string, hunkIndex: number) => {
    const key = `${path}:${hunkIndex}`;
    setExpandedHunks((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const expandAllFiles = useCallback(() => {
    if (comparison.data) {
      setExpandedFiles(new Set(comparison.data.files.map(f => f.path)));
      // Also expand all hunks
      const allHunks = new Set<string>();
      comparison.data.files.forEach(file => {
        file.hunks.forEach(hunk => {
          allHunks.add(`${file.path}:${hunk.index}`);
        });
      });
      setExpandedHunks(allHunks);
    }
  }, [comparison.data]);

  const collapseAllFiles = useCallback(() => {
    setExpandedFiles(new Set());
    setExpandedHunks(new Set());
  }, []);

  if (!repo) return null;

  const totalLines = comparison.data?.files.reduce((sum, f) => 
    sum + f.hunks.reduce((hSum, h) => hSum + h.lines.length, 0), 0) ?? 0;
  const isLargeDiff = totalLines > 5000;

  return (
    <div className="compare-workspace panel">
      <div className="compare-toolbar">
        <div className="compare-toolbar-left">
          <div className="compare-reference">
            <label htmlFor="compare-left">Base</label>
            <input 
              id="compare-left" 
              list="compare-reference-options" 
              value={left}
              onChange={(event) => setLeft(event.target.value)} 
              placeholder="Branch, tag or commit…" 
            />
          </div>
          <span className="compare-arrow" aria-hidden="true">→</span>
          <div className="compare-reference">
            <label htmlFor="compare-right">Compare</label>
            <input 
              id="compare-right" 
              list="compare-reference-options" 
              value={right}
              onChange={(event) => setRight(event.target.value)} 
              placeholder="Branch, tag or commit SHA…" 
            />
            <datalist id="compare-reference-options">
              {refs.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </datalist>
          </div>
        </div>
        <div className="compare-toolbar-right">
          <button 
            className="compare-toggle-button"
            onClick={() => setShowCommits(!showCommits)}
            aria-pressed={showCommits}
          >
            Commits ({rightOnly.data?.length ?? "…"})
          </button>
          <label className="compare-checkbox">
            <input
              type="checkbox"
              checked={wordDiffEnabled}
              onChange={(e) => setWordDiffEnabled(e.target.checked)}
              disabled={isLargeDiff}
            />
            <span>Word diff</span>
          </label>
        </div>
      </div>

      {left === right && right && <EmptyState>Choose two different references.</EmptyState>}
      
      {comparison.isLoading && (
        <div className="compare-loading">
          <div className="compare-loading-spinner" />
          <p>Comparing references…</p>
        </div>
      )}
      
      {comparison.error && <EmptyState>Could not compare these references. Refresh repository refs and try again.</EmptyState>}
      
      {comparison.data && (
        <>
          <div className="compare-summary">
            <div className="compare-summary-badges">
              <span className="badge">{comparison.data.files.length} files</span>
              <span className="badge">{comparison.data.left_only} commits only in base</span>
              <span className="badge">{comparison.data.right_only} commits only in compare</span>
              {comparison.data.merge_base
                ? <span className="muted mono">Merge base {comparison.data.merge_base.slice(0, 10)}</span>
                : <span className="badge warn">Unrelated histories</span>}
            </div>
            <div className="compare-summary-actions">
              <button onClick={expandAllFiles} disabled={comparison.data.files.length === 0}>
                Expand all
              </button>
              <button onClick={collapseAllFiles} disabled={expandedFiles.size === 0}>
                Collapse all
              </button>
            </div>
          </div>

          {showCommits && (
            <div className="compare-commits-panel">
              <div className="compare-commits-header">
                <h3>Compare-only commits</h3>
                <button onClick={() => setShowCommits(false)}>✕</button>
              </div>
              {rightOnly.isLoading && <p className="muted">Loading commits unique to the compare reference…</p>}
              {rightOnly.error && <p className="muted">Could not load compare-only commits.</p>}
              {rightOnly.data && rightOnly.data.length > 100 && (
                <p className="muted">Showing the most recent 100 commits. Use History filters for larger ranges.</p>
              )}
              {rightOnly.data?.length === 0 && <p className="muted">No commits exist only in this compare reference.</p>}
              {rightOnly.data?.map((commit) => (
                <label className="compare-commit-row" key={commit.sha}>
                  <input 
                    type="checkbox" 
                    checked={queued.includes(commit.sha)} 
                    disabled={!queued.includes(commit.sha) && queued.length >= 64}
                    onChange={(event) => setQueued((previous) => event.target.checked
                      ? previous.length < 64 ? [...previous, commit.sha] : previous
                      : previous.filter((sha) => sha !== commit.sha))} 
                  />
                  <span className="mono muted">{commit.short_sha}</span>
                  <span className="compare-commit-subject">{commit.subject}</span>
                  <span className="muted">{commit.author_name}</span>
                </label>
              ))}
              {queued.length > 0 && (
                <div className="compare-commit-actions">
                  <button className="primary" onClick={applyQueue}>
                    Cherry-pick {queued.length} selected
                  </button>
                  <button onClick={() => setQueued([])}>Clear</button>
                  <span className="muted">Queue is applied oldest first; maximum 64 commits.</span>
                </div>
              )}
            </div>
          )}

          {comparison.data.files.length === 0 ? (
            <EmptyState>No file differences between these references.</EmptyState>
          ) : (
            <div className="compare-diff">
              {isLargeDiff && (
                <div className="compare-large-diff-warning">
                  <span className="compare-warning-icon">⚠</span>
                  <div>
                    <strong>Large diff detected ({totalLines.toLocaleString()} lines)</strong>
                    <p className="muted">Word diff has been disabled for performance. Expand files to view diffs.</p>
                  </div>
                </div>
              )}
              <DiffViewer 
                files={comparison.data.files}
                expandedFiles={expandedFiles}
                expandedHunks={expandedHunks}
                onToggleFile={toggleFileExpansion}
                onToggleHunk={toggleHunkExpansion}
                wordDiffEnabled={wordDiffEnabled && !isLargeDiff}
              />
            </div>
          )}
        </>
      )}
      
      {!comparison.isLoading && !comparison.data && !comparison.error && !right && (
        <EmptyState>Select a second branch, tag or commit reference to compare.</EmptyState>
      )}
    </div>
  );
}
