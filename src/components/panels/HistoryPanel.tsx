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
import { BisectPanel } from "./BisectPanel";

const PAGE = 100;
const LANE_WIDTH = 12;
const ROW_HEIGHT = 38;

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
  const [view, setView] = useState<"history" | "bisect">("history");
  useEffect(() => setView("history"), [repo, historyPath]);
  if (!repo) return null;
  if (historyPath) return <FileHistoryPanel repo={repo} path={historyPath} />;
  return (
    <div className="history-workspace">
      <nav className="inspect-panel-nav" aria-label="History workspace">
        <button className={view === "history" ? "active" : ""} aria-pressed={view === "history"} onClick={() => setView("history")}>Commit History</button>
        <button className={view === "bisect" ? "active" : ""} aria-pressed={view === "bisect"} onClick={() => setView("bisect")}>Regression Bisect</button>
      </nav>
      {view === "history" ? <CommitHistoryPanel repo={repo} /> : <BisectPanel repo={repo} />}
    </div>
  );
}

function CommitHistoryPanel({ repo }: { repo: string }) {
  const commit = useSelectionStore((state) => state.commit);
  const selectCommit = useSelectionStore((state) => state.selectCommit);
  const setHistoryPath = useSelectionStore((state) => state.setHistoryPath);
  const showDialog = useDialogStore((state) => state.show);
  const [limit, setLimit] = useState(PAGE);
  const [showFilters, setShowFilters] = useState(false);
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
    setShowFilters(false);
  };

  const clearFilters = () => {
    const empty = { grep: "", author: "", path: "", pickaxe: "", since: "", until: "", signatures: false };
    setDraft(empty);
    setFilters(empty);
    setQueued([]);
    setLimit(PAGE);
    setShowFilters(false);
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

  const hasActiveFilters = Object.values(filters).some(v => v !== "" && v !== false);

  if (log.isLoading && !log.data) return <EmptyState>Loading commit history…</EmptyState>;
  if (log.error) return <EmptyState>Could not load commit history. Check the filters and repository state.</EmptyState>;

  return (
    <div className="history-panel panel">
      <div className="history-panel-header">
        <div>
          <h2>Commit History</h2>
          <p className="muted">Browse, search, and manage commit history</p>
        </div>
        <div className="history-panel-actions">
          <button 
            className={showFilters ? "active" : ""}
            onClick={() => setShowFilters(!showFilters)}
          >
            <span className="filter-icon">🔍</span>
            {showFilters ? "Hide Filters" : "Show Filters"}
          </button>
          {hasActiveFilters && <button onClick={clearFilters}>Clear Filters</button>}
        </div>
      </div>

      {showFilters && (
        <div className="history-filter-panel">
          <div className="history-filter-grid">
            <label className="form-field">
              <span>Commit message</span>
              <input 
                value={draft.grep} 
                placeholder="Message contains…" 
                onChange={(event) => setDraft({ ...draft, grep: event.target.value })} 
              />
            </label>
            <label className="form-field">
              <span>Author</span>
              <input 
                value={draft.author} 
                placeholder="Name or email…" 
                onChange={(event) => setDraft({ ...draft, author: event.target.value })} 
              />
            </label>
            <label className="form-field">
              <span>File path</span>
              <input 
                value={draft.path} 
                placeholder="src/module/file.ts" 
                onChange={(event) => setDraft({ ...draft, path: event.target.value })} 
              />
            </label>
            <label className="form-field">
              <span>Code change contains</span>
              <input 
                value={draft.pickaxe} 
                placeholder="Search added/removed text…" 
                onChange={(event) => setDraft({ ...draft, pickaxe: event.target.value })} 
              />
            </label>
            <label className="form-field">
              <span>From date</span>
              <input 
                type="date" 
                value={draft.since} 
                onChange={(event) => setDraft({ ...draft, since: event.target.value })} 
              />
            </label>
            <label className="form-field">
              <span>Until date</span>
              <input 
                type="date" 
                value={draft.until} 
                onChange={(event) => setDraft({ ...draft, until: event.target.value })} 
              />
            </label>
          </div>
          <div className="history-filter-actions">
            <label className="check-field">
              <input 
                type="checkbox" 
                checked={draft.signatures} 
                onChange={(event) => setDraft({ ...draft, signatures: event.target.checked })} 
              />
              <span>Verify commit signatures (slower)</span>
            </label>
            <div className="filter-buttons">
              <button className="primary" onClick={applyFilters}>Apply Filters</button>
              <button onClick={clearFilters}>Clear</button>
            </div>
          </div>
          <p className="history-filter-note">Content search uses Git's pickaxe search over changed lines.</p>
        </div>
      )}

      <div className="history-toolbar">
        <div className="history-toolbar-info">
          <span className="history-commit-count">{log.data?.length ?? 0}</span>
          <span className="muted">commits loaded</span>
          {hasActiveFilters && <span className="badge">Filtered</span>}
        </div>
        <div className="history-toolbar-actions">
          <button disabled={(log.data?.length ?? 0) < 2} onClick={() => showDialog("rebase")}>
            Interactive Rebase…
          </button>
          {queued.length > 0 && (
            <>
              <span className="badge">{queued.length} selected</span>
              <button className="primary" onClick={cherryPickSelection}>Cherry-pick Queue</button>
              <button onClick={() => setQueued([])}>Clear Selection</button>
            </>
          )}
          {(log.data?.length ?? 0) >= limit && limit < 500 && (
            <button onClick={() => setLimit((value) => Math.min(500, value + PAGE))}>Load More</button>
          )}
        </div>
      </div>

      {(log.data?.length ?? 0) === 0 ? (
        <EmptyState>No commits match the current filters.</EmptyState>
      ) : (
        <div className="history-workspace">
          <div className="history-commit-list" aria-label="Commit list">
            <VirtualList 
              items={log.data ?? []} 
              itemHeight={ROW_HEIGHT} 
              height={560} 
              label="Commit history"
              renderItem={(item, index) => {
                const row = graph.rows[index];
                const checked = queued.includes(item.sha);
                const isSelected = commit === item.sha;
                return (
                  <div 
                    className={`history-commit-row ${isSelected ? 'selected' : ''} ${checked ? 'queued' : ''}`}
                  >
                    <input 
                      type="checkbox" 
                      aria-label={`Queue ${item.short_sha} ${item.subject}`}
                      checked={checked}
                      disabled={!checked && queued.length >= 64}
                      onChange={(event) => setQueued((previous) => event.target.checked
                        ? previous.length < 64 ? [...previous, item.sha] : previous
                        : previous.filter((sha) => sha !== item.sha))} 
                    />
                    {row && <LaneCell lane={row.lane} passing={row.passing} parentLanes={row.parentLanes} width={graph.width} />}
                    <button 
                      className="history-commit-subject"
                      aria-pressed={isSelected}
                      onClick={() => { selectCommit(item.sha); setFileForPatch(null); }}
                    >
                      {item.subject}
                    </button>
                    <div className="history-commit-meta">
                      {item.refs.slice(0, 2).map((ref) => (
                        <span key={ref} className="badge">{ref}</span>
                      ))}
                      {item.signature && item.signature !== "N" && (
                        <span 
                          className={`badge ${item.signature === "G" ? "ok" : "warn"}`} 
                          title={`Signature status: ${item.signature}`}
                        >
                          {item.signature}
                        </span>
                      )}
                      <span className="mono muted">{item.short_sha}</span>
                    </div>
                  </div>
                );
              }} 
            />
          </div>

          <div className="history-commit-detail" aria-label="Commit detail">
            {!commit && (
              <div className="history-empty-detail">
                <div className="history-empty-icon">📜</div>
                <h3>Select a commit</h3>
                <p className="muted">Choose a commit from the list to inspect its details</p>
              </div>
            )}
            {detail.isLoading && <EmptyState>Loading commit details…</EmptyState>}
            {detail.data && (
              <div className="history-detail-content">
                <div className="history-detail-header">
                  <div className="history-detail-title">
                    <h3>{detail.data.summary.subject}</h3>
                    <div className="history-detail-meta">
                      <span className="muted">{detail.data.summary.author_name}</span>
                      <span className="muted">·</span>
                      <span className="muted">{detail.data.summary.author_email}</span>
                      <span className="muted">·</span>
                      <span className="muted">{relativeTime(detail.data.summary.author_unix)}</span>
                    </div>
                  </div>
                  <div className="history-detail-actions">
                    <button onClick={() => void navigator.clipboard?.writeText(detail.data!.summary.sha)}>
                      Copy Hash
                    </button>
                    <button onClick={() => void run(() => cherryPickCommit(repo, detail.data!.summary.sha))}>
                      Cherry-pick
                    </button>
                    <button onClick={() => confirm({
                      title: "Revert this commit?",
                      description: "Git creates a new commit that reverses this change. Existing history is preserved.",
                      confirmLabel: "Revert",
                      onConfirm: async () => { await run(() => revertCommit(repo, detail.data!.summary.sha)); },
                    })}>
                      Revert
                    </button>
                  </div>
                </div>

                <div className="history-detail-card">
                  <div className="history-detail-card-header">
                    <h4>Commit</h4>
                    <span className="mono muted">{detail.data.summary.sha}</span>
                  </div>
                  {detail.data.body && (
                    <pre className="history-detail-body">{detail.data.body}</pre>
                  )}
                </div>

                <div className="history-detail-card">
                  <div className="history-detail-card-header">
                    <h4>Changed Files</h4>
                    <span className="badge">{detail.data.files.length}</span>
                  </div>
                  <ul className="history-file-list">
                    {detail.data.files.map((file) => (
                      <li 
                        key={file.path} 
                        className={`history-file-item ${fileForPatch === file.path ? 'active' : ''}`}
                      >
                        <button 
                          className="history-file-path"
                          onClick={() => setFileForPatch(file.path)}
                        >
                          {file.path}
                        </button>
                        <span className="badge">{file.status}</span>
                        <button 
                          className="history-file-action"
                          onClick={() => setHistoryPath(file.path)}
                        >
                          File History
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>

                {patch.data && (
                  <div className="history-detail-card history-detail-diff">
                    <div className="history-detail-card-header">
                      <h4>Diff</h4>
                      <button onClick={() => setFileForPatch(null)}>Close</button>
                    </div>
                    <DiffViewer files={patch.data} autoExpand={true} />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
