import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { repoKey } from "../../hooks/useRepository";
import { fileBlame, fileHistory, commitDetail, commitPatch } from "../../services/git-api/history";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { revertCommit, cherryPickCommit } from "../../services/git-api/commits";
import { DiffViewer } from "../diff/DiffViewer";
import { EmptyState } from "../common/EmptyState";
import { VirtualList } from "../common/VirtualList";
import { relativeTime } from "../../utils/format";

export function FileHistoryPanel({ repo, path }: { repo: string; path: string }) {
  const selectedCommit = useSelectionStore((state) => state.commit);
  const [limit, setLimit] = useState(100);
  const [showBlame, setShowBlame] = useState(false);
  const selectCommit = useSelectionStore((state) => state.selectCommit);
  const setHistoryPath = useSelectionStore((state) => state.setHistoryPath);
  const commits = useQuery({
    queryKey: repoKey(repo, "file-history", path, String(limit)),
    queryFn: () => fileHistory(repo, path, limit, 0),
  });
  const active = commits.data?.find((commit) => commit.sha === selectedCommit) ?? commits.data?.[0];
  const detail = useQuery({
    queryKey: repoKey(repo, "commit", active?.sha ?? ""),
    queryFn: () => commitDetail(repo, active!.sha),
    enabled: Boolean(active),
  });
  const patch = useQuery({
    queryKey: repoKey(repo, "file-history-patch", active?.sha ?? "", path),
    queryFn: () => commitPatch(repo, active!.sha),
    enabled: Boolean(active),
  });
  const blame = useQuery({
    queryKey: repoKey(repo, "file-blame", path),
    queryFn: () => fileBlame(repo, path),
    enabled: showBlame,
  });
  const run = useCommand();
  const confirm = useDestructiveAction();

  return (
    <div className="file-history-panel panel">
      <div className="file-history-header">
        <div>
          <h2>File History</h2>
          <p className="muted">
            <span className="mono">{path}</span>
            <span className="muted"> · Track changes and attribution</span>
          </p>
        </div>
        <div className="file-history-actions">
          <button onClick={() => setHistoryPath(null)}>Repository History</button>
          <button 
            className={showBlame ? "active" : ""}
            onClick={() => {
              setShowBlame(!showBlame);
              if (!showBlame) void blame.refetch();
            }}
          >
            {showBlame ? "Hide Blame" : "Show Blame"}
          </button>
        </div>
      </div>

      <div className="file-history-workspace">
        <div className="file-history-commits" aria-label="File commits">
          <div className="file-history-section-header">
            <h3>Commits ({commits.data?.length ?? 0})</h3>
            {(commits.data?.length ?? 0) >= limit && limit < 500 && (
              <button onClick={() => setLimit((value) => Math.min(500, value + 100))}>
                Load More
              </button>
            )}
          </div>

          {commits.isLoading && <EmptyState>Loading file history…</EmptyState>}
          {commits.error && <EmptyState>Could not read file history. The file may be untracked or renamed outside Git's detection.</EmptyState>}
          {commits.data?.length === 0 && <EmptyState>No committed history for this file.</EmptyState>}
          
          {commits.data && commits.data.length > 0 && (
            <VirtualList 
              items={commits.data} 
              itemHeight={48} 
              height={480} 
              label="File history commits"
              renderItem={(commit) => (
                <button 
                  className={`file-history-commit ${active?.sha === commit.sha ? 'active' : ''}`}
                  aria-pressed={active?.sha === commit.sha}
                  onClick={() => selectCommit(commit.sha)}
                >
                  <div className="file-history-commit-main">
                    <span className="file-history-subject">{commit.subject}</span>
                    <div className="file-history-meta">
                      <span className="muted">{commit.author_name}</span>
                      <span className="muted">·</span>
                      <span className="muted">{relativeTime(commit.author_unix)}</span>
                      <span className="mono muted">{commit.short_sha}</span>
                    </div>
                  </div>
                </button>
              )} 
            />
          )}
        </div>

        <div className="file-history-detail" aria-label="File history details">
          {active && detail.data ? (
            <div className="file-history-detail-content">
              <div className="file-history-detail-header">
                <div className="file-history-detail-title">
                  <h3>{detail.data.summary.subject}</h3>
                  <div className="file-history-detail-meta">
                    <span className="muted">{detail.data.summary.author_name}</span>
                    <span className="muted">·</span>
                    <span className="muted">{relativeTime(detail.data.summary.author_unix)}</span>
                    <span className="muted">·</span>
                    <span className="mono muted">{active.sha}</span>
                  </div>
                </div>
                <div className="file-history-detail-actions">
                  <button onClick={() => void navigator.clipboard?.writeText(active.sha)}>
                    Copy Hash
                  </button>
                  <button onClick={() => void run(() => cherryPickCommit(repo, active.sha))}>
                    Cherry-pick
                  </button>
                  <button onClick={() => confirm({
                    title: "Revert this commit?",
                    description: "Git creates a new commit that reverses this change. Existing history is preserved.",
                    confirmLabel: "Revert commit",
                    onConfirm: async () => { await run(() => revertCommit(repo, active.sha)); },
                  })}>
                    Revert
                  </button>
                </div>
              </div>

              {patch.data && (
                <div className="file-history-diff-card">
                  <DiffViewer files={patch.data} autoExpand={true} />
                </div>
              )}
            </div>
          ) : (
            <div className="file-history-empty">
              <div className="file-history-empty-icon">📄</div>
              <h3>Select a commit</h3>
              <p className="muted">Choose a commit to inspect the historical change</p>
            </div>
          )}

          {showBlame && (
            <div className="file-history-blame-section">
              <div className="file-history-section-header">
                <h3>Line Attribution ({blame.data?.length ?? 0} lines)</h3>
                {blame.isFetching && <span className="muted">Loading…</span>}
              </div>
              
              {blame.error && <p className="muted" role="status">Blame is unavailable for this file. Try a committed text file.</p>}
              
              {blame.data && (
                <div className="file-history-blame-list">
                  <VirtualList
                    items={blame.data}
                    itemHeight={28}
                    height={360}
                    label="Git blame lines"
                    renderItem={(line) => (
                      <div className="blame-row">
                        <button
                          className="blame-commit mono"
                          title={line.summary}
                          disabled={/^0+$/.test(line.sha)}
                          onClick={() => selectCommit(line.sha)}
                        >
                          {line.short_sha}
                        </button>
                        <span className="blame-author" title={line.author_email}>{line.author}</span>
                        <span className="blame-line-number">{line.line_number}</span>
                        <code className="blame-content">{line.content || " "}</code>
                      </div>
                    )}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
