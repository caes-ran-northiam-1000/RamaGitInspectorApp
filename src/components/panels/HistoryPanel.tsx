import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useLog, repoKey } from "../../hooks/useRepository";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { commitDetail, commitPatch } from "../../services/git-api/history";
import { cherryPickCommit, revertCommit } from "../../services/git-api/commits";
import { DiffViewer } from "../diff/DiffViewer";
import { EmptyState } from "../common/EmptyState";
import { relativeTime } from "../../utils/format";
import { layoutLanes } from "../../utils/graphLanes";
import { VirtualList } from "../common/VirtualList";

const PAGE = 100;
const LANE_WIDTH = 12;
const ROW_HEIGHT = 30;

/** Draws the lane structure for one row: the commit's dot, the lines passing through, and lines to its parents. */
function LaneCell({ lane, passing, parentLanes, width }: { lane: number; passing: number[]; parentLanes: number[]; width: number }) {
  const x = (i: number) => i * LANE_WIDTH + LANE_WIDTH / 2;
  const h = ROW_HEIGHT;
  return (
    <svg width={Math.max(1, width) * LANE_WIDTH} height={h} aria-hidden="true" focusable="false" style={{ flex: "none" }}>
      {passing.map((p) => (
        <line key={`p${p}`} x1={x(p)} y1={0} x2={x(p)} y2={h} className="lane-line" />
      ))}
      <line x1={x(lane)} y1={h / 2} x2={x(lane)} y2={h} className="lane-line" />
      {parentLanes.filter((p) => p !== lane).map((p) => (
        <line key={`m${p}`} x1={x(lane)} y1={h / 2} x2={x(p)} y2={h} className="lane-line" />
      ))}
      <circle cx={x(lane)} cy={h / 2} r={4} className="lane-dot" />
    </svg>
  );
}

export function HistoryPanel() {
  const repo = useSelectionStore((s) => s.repoPath);
  const commit = useSelectionStore((s) => s.commit);
  const selectCommit = useSelectionStore((s) => s.selectCommit);
  const [limit, setLimit] = useState(PAGE);
  const log = useLog(repo, limit);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [fileForPatch, setFileForPatch] = useState<string | null>(null);

  const graph = useMemo(() => layoutLanes((log.data ?? []).map((c) => ({ sha: c.sha, parents: c.parents }))), [log.data]);

  const detail = useQuery({
    queryKey: repoKey(repo ?? "", "commit", commit ?? ""),
    queryFn: () => commitDetail(repo!, commit!),
    enabled: Boolean(repo && commit),
  });

  const patch = useQuery({
    queryKey: repoKey(repo ?? "", "commit-patch", commit ?? "", fileForPatch ?? ""),
    queryFn: () => commitPatch(repo!, commit!, fileForPatch ?? undefined),
    enabled: Boolean(repo && commit && fileForPatch),
  });

  if (!repo) return null;
  if (log.isLoading) return <EmptyState>Loading history…</EmptyState>;
  if (log.data?.length === 0) return <EmptyState>This repository has no commits yet.</EmptyState>;

  return (
    <div className="two-pane panel">
      <div className="pane" aria-label="Commit list">
        <VirtualList
          items={log.data ?? []}
          itemHeight={32}
          height={560}
          label="Commits"
          renderItem={(c, index) => {
            const row = graph.rows[index];
            return (
              <div className={commit === c.sha ? "selected" : undefined}
                style={{ display: "flex", alignItems: "center", gap: 8, height: 32, padding: "2px 6px", minWidth: 0, background: commit === c.sha ? "var(--hunk-bg)" : "transparent" }}>
                {row && <LaneCell lane={row.lane} passing={row.passing} parentLanes={row.parentLanes} width={graph.width} />}
                <button className="link grow" style={{ textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                  aria-pressed={commit === c.sha} onClick={() => { selectCommit(c.sha); setFileForPatch(null); }}>
                  {c.subject}
                </button>
                {c.refs.slice(0, 2).map((r) => <span key={r} className="badge">{r}</span>)}
                <span className="mono muted">{c.short_sha}</span>
              </div>
            );
          }}
        />
        {(log.data?.length ?? 0) >= limit && (
          <button style={{ marginTop: 8 }} onClick={() => setLimit((n) => n + PAGE)}>Load more</button>
        )}
      </div>

      <div className="pane" aria-label="Commit detail">
        {!commit && <EmptyState>Select a commit to see its details.</EmptyState>}
        {detail.data && (
          <>
            <h3 style={{ margin: "0 0 4px" }}>{detail.data.summary.subject}</h3>
            <p className="muted" style={{ margin: "0 0 8px" }}>
              {detail.data.summary.author_name} · {relativeTime(detail.data.summary.author_unix)} · <span className="mono">{detail.data.summary.sha}</span>
            </p>
            {detail.data.body && <pre style={{ whiteSpace: "pre-wrap", margin: "0 0 12px" }}>{detail.data.body}</pre>}
            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              <button onClick={() => void navigator.clipboard?.writeText(detail.data!.summary.sha)}>Copy hash</button>
              <button
                onClick={() => confirm({
                  title: "Revert this commit?",
                  description: "A new commit is created that undoes these changes. History is not rewritten.",
                  confirmLabel: "Revert",
                  onConfirm: async () => { await run(() => revertCommit(repo, detail.data!.summary.sha)); },
                })}
              >
                Revert
              </button>
              <button onClick={() => void run(() => cherryPickCommit(repo, detail.data!.summary.sha))}>Cherry-pick</button>
            </div>
            <h3 className="section-title">Changed files ({detail.data.files.length})</h3>
            <ul className="list">
              {detail.data.files.map((f) => (
                <li key={f.path} className={fileForPatch === f.path ? "selected" : undefined}>
                  <button className="link grow" style={{ textAlign: "left" }} onClick={() => setFileForPatch(f.path)}>{f.path}</button>
                  <span className="badge">{f.status}</span>
                </li>
              ))}
            </ul>
            {patch.data && <div style={{ marginTop: 12 }}><DiffViewer files={patch.data} /></div>}
          </>
        )}
      </div>
    </div>
  );
}
