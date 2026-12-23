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
    enabled: false,
  });
  const run = useCommand();
  const confirm = useDestructiveAction();

  return (
    <div className="file-history-workspace">
      <div className="file-history-toolbar">
        <div>
          <strong className="mono">{path}</strong>
          <span className="muted"> · File history and attribution</span>
        </div>
        <div className="row">
          <button onClick={() => setHistoryPath(null)}>Repository history</button>
          <button onClick={() => void blame.refetch()} disabled={blame.isFetching}>Load blame</button>
        </div>
      </div>
      <div className="two-pane panel file-history-body">
        <div className="pane" aria-label="File commits">
          <h3 className="section-title">Commits affecting this file ({commits.data?.length ?? 0})</h3>
          {commits.isLoading && <EmptyState>Loading file history…</EmptyState>}
          {commits.error && <EmptyState>Could not read file history. The file may be untracked or renamed outside Git's detection.</EmptyState>}
          {commits.data?.length === 0 && <EmptyState>No committed history for this file.</EmptyState>}
          {commits.data && commits.data.length > 0 && (
            <VirtualList items={commits.data} itemHeight={42} height={480} label="File history commits"
              renderItem={(commit) => (
                <button className="file-history-commit" aria-pressed={active?.sha === commit.sha}
                  onClick={() => selectCommit(commit.sha)}>
                  <span className="file-history-subject">{commit.subject}</span>
                  <span className="file-history-meta">{commit.author_name} · {relativeTime(commit.author_unix)} · {commit.short_sha}</span>
                </button>
              )} />
          )}
          {(commits.data?.length ?? 0) >= limit && limit < 500 && (
            <button style={{ marginTop: 8 }} onClick={() => setLimit((value) => Math.min(500, value + 100))}>
              Load more file history
            </button>
          )}
        </div>
        <div className="pane" aria-label="File history details">
          {active && detail.data ? <>
            <h3 style={{ margin: "0 0 4px" }}>{detail.data.summary.subject}</h3>
            <p className="muted">{detail.data.summary.author_name} · {relativeTime(detail.data.summary.author_unix)} · <span className="mono">{active.sha}</span></p>
            <div className="row" style={{ gap: 6, marginBottom: 10 }}>
              <button onClick={() => void navigator.clipboard?.writeText(active.sha)}>Copy hash</button>
              <button onClick={() => void run(() => cherryPickCommit(repo, active.sha))}>Cherry-pick</button>
              <button onClick={() => confirm({
                title: "Revert this commit?",
                description: "Git creates a new commit that reverses this change. Existing history is preserved.",
                confirmLabel: "Revert commit",
                onConfirm: async () => { await run(() => revertCommit(repo, active.sha)); },
              })}>Revert</button>
            </div>
            {patch.data && <DiffViewer files={patch.data} autoExpand={true} />}
          </> : <EmptyState>Select a commit to inspect the historical change.</EmptyState>}
          {blame.isFetching && <p className="muted">Loading blame…</p>}
          {blame.data && <>
            <h3 className="section-title">Line attribution ({blame.data.length} lines)</h3>
            <VirtualList
              items={blame.data}
              itemHeight={25}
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
                  <code>{line.content || " "}</code>
                </div>
              )}
            />
          </>}
          {blame.error && <p className="muted" role="status">Blame is unavailable for this file. Try a committed text file.</p>}
        </div>
      </div>
    </div>
  );
}
