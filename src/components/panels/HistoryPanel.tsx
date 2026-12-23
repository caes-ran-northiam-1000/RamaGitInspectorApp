import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { repoKey } from "../../hooks/useRepository";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { commitDetail, commitLog, commitPatch } from "../../services/git-api/history";
import { cherryPickCommits, cherryPickCommit, revertCommit } from "../../services/git-api/commits";
import { DiffViewer } from "../diff/DiffViewer";
import { EmptyState } from "../common/EmptyState";
import { relativeTime } from "../../utils/format";
import { layoutLanes } from "../../utils/graphLanes";
import { VirtualList } from "../common/VirtualList";
import { FileHistoryPanel } from "./FileHistoryPanel";

const PAGE = 100;
const LANE_WIDTH = 12;
const ROW_HEIGHT = 30;
interface HistoryFilters {
  grep: string;
  author: string;
  path: string;
  pickaxe: string;
  since: string;
  until: string;
  signatures: boolean;
}

function LaneCell({ lane, passing, parentLanes, width }: { lane: number; passing: number[]; parentLanes: number[]; width: number }) {
  const x = (index: number) => index * LANE_WIDTH + LANE_WIDTH / 2;
  return (
    <svg width={Math.max(1, width) * LANE_WIDTH} height={ROW_HEIGHT} aria-hidden="true" focusable="false" style={{ flex: "none" }}>
      {passing.map((item) => <line key={`p${item}`} x1={x(item)} y1={0} x2={x(item)} y2={ROW_HEIGHT} className="lane-line" />)}
      <line x1={x(lane)} y1={ROW_HEIGHT / 2} x2={x(lane)} y2={ROW_HEIGHT} className="lane-line" />
      {parentLanes.filter((item) => item !== lane).map((item) => (
        <line key={`m${item}`} x1={x(lane)} y1={ROW_HEIGHT / 2} x2={x(item)} y2={ROW_HEIGHT} className="lane-line" />
      ))}
      <circle cx={x(lane)} cy={ROW_HEIGHT / 2} r={4} className="lane-dot" />
    </svg>
  );
}

export function HistoryPanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const historyPath = useSelectionStore((state) => state.historyPath);
  if (!repo) return null;
  return historyPath
    ? <FileHistoryPanel repo={repo} path={historyPath} />
    : <CommitHistoryPanel repo={repo} />;
}

function CommitHistoryPanel({ repo }: { repo: string }) {
  const commit = useSelectionStore((state) => state.commit);
  const selectCommit = useSelectionStore((state) => state.selectCommit);
  const setHistoryPath = useSelectionStore((state) => state.setHistoryPath);
  const showDialog = useDialogStore((state) => state.show);
  const [limit, setLimit] = useState(PAGE);
  const [draft, setDraft] = useState<HistoryFilters>({
    grep: "", author: "", path: "", pickaxe: "", since: "", until: "", signatures: false,
  });
  const [filters, setFilters] = useState<HistoryFilters>({
    grep: "", author: "", path: "", pickaxe: "", since: "", until: "", signatures: false,
  });
  const [queued, setQueued] = useState<string[]>([]);
  const [fileForPatch, setFileForPatch] = useState<string | null>(null);
  const run = useCommand();
  const confirm = useDestructiveAction();

  useEffect(() => { setQueued([]); }, [repo]);

  const log = useQuery({
    queryKey: repoKey(repo, "history-search", String(limit), filters.grep, filters.author, filters.path,
      filters.pickaxe, filters.since, filters.until),
    queryFn: () => commitLog({
      repo, limit: Math.min(limit, 500), skip: 0, signatures: filters.signatures,
      grep: filters.grep || null,
      author: filters.author || null,
      path: filters.path || null,
      pickaxe: filters.pickaxe || null,
      since: filters.since || null,
      until: filters.until || null,
    }),
  });

  const graph = useMemo(() => layoutLanes((log.data ?? []).map((item) => ({
    sha: item.sha, parents: item.parents,
  }))), [log.data]);

  const detail = useQuery({
    queryKey: repoKey(repo, "commit", commit ?? ""),
    queryFn: () => commitDetail(repo, commit!),
    enabled: Boolean(commit),
  });
  const patch = useQuery({
    queryKey: repoKey(repo, "commit-patch", commit ?? "", fileForPatch ?? ""),
    queryFn: () => commitPatch(repo, commit!, fileForPatch ?? undefined),
    enabled: Boolean(commit && fileForPatch),
  });

  const applyFilters = () => {
    setLimit(PAGE);
    setQueued([]);
    setFilters({ ...draft });
  };
  const selectedCommits = (log.data ?? [])
    .filter((item) => queued.includes(item.sha))
    .reverse()
    .map((item) => item.sha);

  const cherryPickSelection = () => confirm({
    title: `Cherry-pick ${selectedCommits.length} selected commits?`,
    description: "Git applies the selected commits oldest first, in the order shown by the history. If a conflict occurs, the normal conflict assistant and continue/abort controls remain available.",
    confirmLabel: "Apply commit queue",
    onConfirm: async () => {
      await run(() => cherryPickCommits(repo, selectedCommits));
      setQueued([]);
    },
  });

  const clearFilters = () => {
    const empty = { grep: "", author: "", path: "", pickaxe: "", since: "", until: "", signatures: false };
    setDraft(empty);
    setFilters(empty);
    setQueued([]);
    setLimit(PAGE);
  };

  if (log.isLoading && !log.data) return <EmptyState>Loading commit history…</EmptyState>;
  if (log.error) return <EmptyState>Could not load commit history. Check the filters and repository state.</EmptyState>;

  return (
    <div className="history-workspace panel">
      <div className="history-search-panel">
        <details>
          <summary>Search and filter history</summary>
          <div className="history-filter-grid">
            <label>Commit message <input value={draft.grep} placeholder="Message contains…" onChange={(event) => setDraft({ ...draft, grep: event.target.value })} /></label>
            <label>Author <input value={draft.author} placeholder="Name or email…" onChange={(event) => setDraft({ ...draft, author: event.target.value })} /></label>
            <label>File path <input value={draft.path} placeholder="src/module/file.ts" onChange={(event) => setDraft({ ...draft, path: event.target.value })} /></label>
            <label>Code change contains <input value={draft.pickaxe} placeholder="Search added/removed text…" onChange={(event) => setDraft({ ...draft, pickaxe: event.target.value })} /></label>
            <label>From <input type="date" value={draft.since} onChange={(event) => setDraft({ ...draft, since: event.target.value })} /></label>
            <label>Until <input type="date" value={draft.until} onChange={(event) => setDraft({ ...draft, until: event.target.value })} /></label>
            <label className="history-signature-filter"><input type="checkbox" checked={draft.signatures} onChange={(event) => setDraft({ ...draft, signatures: event.target.checked })} /> Verify commit signatures (slower)</label>
          </div>
          <div className="row" style={{ gap: 8, marginTop: 8 }}>
            <button className="primary" onClick={applyFilters}>Apply filters</button>
            <button onClick={clearFilters}>Clear</button>
            <span className="muted">Content search uses Git's pickaxe search over changed lines.</span>
          </div>
        </details>
      </div>
      <div className="history-commit-actions">
        <span className="muted">{log.data?.length ?? 0} commits loaded · queue limit 64</span>
        <span style={{ flex: 1 }} />
        <button disabled={(log.data?.length ?? 0) < 2} onClick={() => showDialog("rebase")}>Interactive rebase…</button>
        {queued.length > 0 && <>
          <span className="badge">{queued.length} selected</span>
          <button className="primary" onClick={cherryPickSelection}>Cherry-pick queue</button>
          <button onClick={() => setQueued([])}>Clear selection</button>
        </>}
        {(log.data?.length ?? 0) >= limit && limit < 500 && (
          <button onClick={() => setLimit((value) => Math.min(500, value + PAGE))}>Load more</button>
        )}
      </div>
      {(log.data?.length ?? 0) === 0
        ? <EmptyState>No commits match the current filters.</EmptyState>
        : <div className="two-pane panel">
          <div className="pane" aria-label="Commit list">
            <VirtualList items={log.data ?? []} itemHeight={34} height={560} label="Commit history"
              renderItem={(item, index) => {
                const row = graph.rows[index];
                const checked = queued.includes(item.sha);
                return (
                  <div className="history-commit-row" style={{ background: commit === item.sha ? "var(--hunk-bg)" : "transparent" }}>
                    <input type="checkbox" aria-label={`Queue ${item.short_sha} ${item.subject}`}
                      checked={checked}
                      disabled={!checked && queued.length >= 64}
                      onChange={(event) => setQueued((previous) => event.target.checked
                        ? previous.length < 64 ? [...previous, item.sha] : previous
                        : previous.filter((sha) => sha !== item.sha))} />
                    {row && <LaneCell lane={row.lane} passing={row.passing} parentLanes={row.parentLanes} width={graph.width} />}
                    <button className="link grow" style={{ textAlign: "left" }} aria-pressed={commit === item.sha}
                      onClick={() => { selectCommit(item.sha); setFileForPatch(null); }}>
                      {item.subject}
                    </button>
                    {item.refs.slice(0, 2).map((ref) => <span key={ref} className="badge">{ref}</span>)}
                    {item.signature && item.signature !== "N" && <span className={item.signature === "G" ? "badge ok" : "badge warn"} title={`Signature status: ${item.signature}`}>{item.signature}</span>}
                    <span className="mono muted">{item.short_sha}</span>
                  </div>
                );
              }} />
          </div>
          <div className="pane" aria-label="Commit detail">
            {!commit && <EmptyState>Select a commit to inspect its details.</EmptyState>}
            {detail.isLoading && <EmptyState>Loading commit details…</EmptyState>}
            {detail.data && <>
              <h3 style={{ margin: "0 0 4px" }}>{detail.data.summary.subject}</h3>
              <p className="muted" style={{ margin: "0 0 8px" }}>
                {detail.data.summary.author_name} · {detail.data.summary.author_email} · {relativeTime(detail.data.summary.author_unix)}
              </p>
              <p className="mono muted">{detail.data.summary.sha}</p>
              {detail.data.body && <pre style={{ whiteSpace: "pre-wrap", margin: "0 0 12px" }}>{detail.data.body}</pre>}
              <div className="row" style={{ gap: 6, marginBottom: 12, flexWrap: "wrap" }}>
                <button onClick={() => void navigator.clipboard?.writeText(detail.data!.summary.sha)}>Copy hash</button>
                <button onClick={() => void run(() => cherryPickCommit(repo, detail.data!.summary.sha))}>Cherry-pick</button>
                <button onClick={() => confirm({
                  title: "Revert this commit?",
                  description: "Git creates a new commit that reverses this change. Existing history is preserved.",
                  confirmLabel: "Revert",
                  onConfirm: async () => { await run(() => revertCommit(repo, detail.data!.summary.sha)); },
                })}>Revert</button>
              </div>
              <h3 className="section-title">Changed files ({detail.data.files.length})</h3>
              <ul className="list">
                {detail.data.files.map((file) => (
                  <li key={file.path} className={fileForPatch === file.path ? "selected" : undefined}>
                    <button className="link grow" style={{ textAlign: "left" }} onClick={() => setFileForPatch(file.path)}>{file.path}</button>
                    <span className="badge">{file.status}</span>
                    <button className="link" onClick={() => setHistoryPath(file.path)}>File history</button>
                  </li>
                ))}
              </ul>
              {patch.data && <div style={{ marginTop: 12 }}><DiffViewer files={patch.data} autoExpand={true} /></div>}
            </>}
          </div>
        </div>}
    </div>
  );
}
