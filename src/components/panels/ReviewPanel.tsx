import { useState, useMemo, useEffect } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useStatus, useDiff } from "../../hooks/useRepository";
import { useCommand } from "../../hooks/useCommand";
import { useToast } from "../common/ToastNotification";
import { DiffViewer } from "../diff/DiffViewer";
import { EmptyState } from "../common/EmptyState";
import * as advanced from "../../services/git-api/advanced";

type ReviewScope = "working" | "staged";

interface SavedReview {
  repo: string;
  scope: ReviewScope;
  selectedHunks: Record<string, number[]>;
  selectedLines: Record<string, { hunk: number; lines: number[] }>;
  timestamp: number;
}

const REVIEW_STORAGE_KEY = "rama.review-sessions.v1";

export function ReviewPanel() {
  const repo = useSelectionStore((state) => state.repoPath);
  const status = useStatus(repo);
  const run = useCommand();
  const toast = useToast();

  const [scope, setScope] = useState<ReviewScope>("working");
  const [selectedHunks, setSelectedHunks] = useState<Record<string, number[]>>({});
  const [selectedLines, setSelectedLines] = useState<Record<string, { hunk: number; lines: number[] }>>({});
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [savedReview, setSavedReview] = useState<SavedReview | null>(null);
  const [filter, setFilter] = useState("");

  const workingDiff = useDiff(repo, "working");
  const stagedDiff = useDiff(repo, "staged");

  const files = useMemo(() => {
    const diff = scope === "working" ? workingDiff.data : scope === "staged" ? stagedDiff.data : [];
    if (!diff) return [];
    if (!filter) return diff;
    const lowerFilter = filter.toLowerCase();
    return diff.filter((f) => f.path.toLowerCase().includes(lowerFilter));
  }, [scope, workingDiff.data, stagedDiff.data, filter]);

  const selectedCount = useMemo(() => {
    return Object.values(selectedHunks).reduce((sum, hunks) => sum + hunks.length, 0);
  }, [selectedHunks]);

  const selectedFileCount = useMemo(() => {
    return Object.keys(selectedHunks).length;
  }, [selectedHunks]);

  useEffect(() => {
    if (!repo) return;
    try {
      const saved = localStorage.getItem(REVIEW_STORAGE_KEY);
      if (saved) {
        const reviews: SavedReview[] = JSON.parse(saved);
        const currentReview = reviews.find((r) => r.repo === repo);
        if (currentReview && Date.now() - currentReview.timestamp < 7 * 24 * 60 * 60 * 1000) {
          setSavedReview(currentReview);
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, [repo]);

  const restoreReview = () => {
    if (!savedReview) return;
    setScope(savedReview.scope);
    setSelectedHunks(savedReview.selectedHunks);
    setSelectedLines(savedReview.selectedLines);
    setSavedReview(null);
    toast.success("Review session restored");
  };

  const saveReview = () => {
    if (!repo) return;
    try {
      const saved = localStorage.getItem(REVIEW_STORAGE_KEY);
      const reviews: SavedReview[] = saved ? JSON.parse(saved) : [];
      const newReview: SavedReview = {
        repo,
        scope,
        selectedHunks,
        selectedLines,
        timestamp: Date.now(),
      };
      const filtered = reviews.filter((r) => r.repo !== repo);
      filtered.push(newReview);
      localStorage.setItem(REVIEW_STORAGE_KEY, JSON.stringify(filtered));
      toast.success("Review session saved");
    } catch {
      toast.error("Failed to save review session");
    }
  };

  const toggleHunk = (path: string, hunkIndex: number) => {
    setSelectedHunks((prev) => {
      const current = prev[path] ?? [];
      const next = current.includes(hunkIndex) ? current.filter((i) => i !== hunkIndex) : [...current, hunkIndex];
      return { ...prev, [path]: next.sort((a, b) => a - b) };
    });
  };

  const toggleLine = (path: string, hunkIndex: number, lineIndex: number) => {
    setSelectedLines((prev) => {
      const key = path;
      const current = prev[key]?.lines ?? [];
      const next = current.includes(lineIndex) ? current.filter((i) => i !== lineIndex) : [...current, lineIndex];
      return { ...prev, [key]: { hunk: hunkIndex, lines: next.sort((a, b) => a - b) } };
    });
  };

  const handleStageSelected = async () => {
    if (!repo || selectedCount === 0) return;
    try {
      for (const [path, hunks] of Object.entries(selectedHunks)) {
        for (const hunk of hunks) {
          if (scope === "working") {
            await advanced.stageHunk(repo, path, hunk);
          } else {
            await advanced.unstageHunk(repo, path, hunk);
          }
        }
      }
      setSelectedHunks({});
      setSelectedLines({});
      toast.success(`Staged ${selectedCount} hunks from ${selectedFileCount} files`);
    } catch {
      toast.error("Failed to stage selected hunks");
    }
  };

  const handleUnstageSelected = async () => {
    if (!repo || selectedCount === 0) return;
    try {
      for (const [path, hunks] of Object.entries(selectedHunks)) {
        for (const hunk of hunks) {
          await advanced.unstageHunk(repo, path, hunk);
        }
      }
      setSelectedHunks({});
      setSelectedLines({});
      toast.success(`Unstaged ${selectedCount} hunks from ${selectedFileCount} files`);
    } catch {
      toast.error("Failed to unstage selected hunks");
    }
  };

  const handleDiscardSelected = async () => {
    if (!repo || selectedCount === 0) return;
    if (selectedCount > 5) {
      toast.error("Discarding more than 5 hunks requires manual confirmation");
      return;
    }
    try {
      for (const [path, hunks] of Object.entries(selectedHunks)) {
        for (const hunk of hunks) {
          await advanced.discardHunk(repo, path, hunk);
        }
      }
      setSelectedHunks({});
      setSelectedLines({});
      toast.success(`Discarded ${selectedCount} hunks from ${selectedFileCount} files`);
    } catch {
      toast.error("Failed to discard selected hunks");
    }
  };

  const totalAdded = useMemo(() => files.reduce((sum, f) => sum + f.hunks.reduce((s, h) => s + h.additions, 0), 0), [files]);
  const totalRemoved = useMemo(() => files.reduce((sum, f) => sum + f.hunks.reduce((s, h) => s + h.deletions, 0), 0), [files]);

  if (!repo) return <EmptyState>No repository open</EmptyState>;

  return (
    <div className="review-panel panel">
      <div className="review-panel-header">
        <div>
          <h2>Review Changes</h2>
          <p className="muted">Review and stage changes across files</p>
        </div>
        <div className="review-panel-actions">
          <div className="review-scope-toggle">
            <button 
              className={scope === "working" ? "active" : ""}
              onClick={() => setScope("working")}
            >
              Working
            </button>
            <button 
              className={scope === "staged" ? "active" : ""}
              onClick={() => setScope("staged")}
            >
              Staged
            </button>
          </div>
          <button onClick={saveReview}>Save Session</button>
        </div>
      </div>

      {savedReview && (
        <div className="review-banner">
          <span>Restore previous review session from {new Date(savedReview.timestamp).toLocaleString()}?</span>
          <div className="review-banner-actions">
            <button className="primary" onClick={restoreReview}>Restore</button>
            <button onClick={() => setSavedReview(null)}>Dismiss</button>
          </div>
        </div>
      )}

      <div className="review-stats-bar">
        <div className="review-stats">
          <span className="review-stat">
            <span className="review-stat-label">Files</span>
            <span className="review-stat-value">{files.length}</span>
          </span>
          <span className="review-stat">
            <span className="review-stat-label">Added</span>
            <span className="review-stat-value text-success">+{totalAdded}</span>
          </span>
          <span className="review-stat">
            <span className="review-stat-label">Removed</span>
            <span className="review-stat-value text-danger">-{totalRemoved}</span>
          </span>
        </div>
        <div className="review-filter">
          <input
            placeholder="Filter files…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
      </div>

      <div className="review-workspace">
        <aside className="review-file-list">
          {files.length === 0 && <EmptyState>No changes to review</EmptyState>}
          {files.map((file) => {
            const hunks = selectedHunks[file.path] ?? [];
            const selectionState = hunks.length === 0 ? "none" : hunks.length === file.hunks.length ? "all" : "partial";
            return (
              <button
                key={file.path}
                className={`review-file-item ${activeFile === file.path ? "active" : ""} selection-${selectionState}`}
                onClick={() => setActiveFile(file.path)}
              >
                <div className="review-file-icon">
                  {file.is_new && <span className="icon">📄</span>}
                  {file.is_deleted && <span className="icon">🗑️</span>}
                  {file.is_rename && <span className="icon">📝</span>}
                  {!file.is_new && !file.is_deleted && !file.is_rename && <span className="icon">📝</span>}
                </div>
                <div className="review-file-content">
                  <div className="review-file-name">{file.path}</div>
                  <div className="review-file-meta">
                    <span className="muted">{file.hunks.length} hunks</span>
                    {selectionState !== "none" && <span className="badge">{hunks.length} selected</span>}
                  </div>
                </div>
                {selectionState !== "none" && (
                  <div className="review-file-indicator" />
                )}
              </button>
            );
          })}
        </aside>

        <main className="review-diff-area">
          {activeFile ? (
            files.find((f) => f.path === activeFile) && (
              <DiffViewer
                files={files.filter((f) => f.path === activeFile)}
                autoExpand={true}
                hunkAction={{
                  label: scope === "working" ? "Stage" : "Unstage",
                  unstage: scope === "staged",
                  onApply: async (path, hunks) => {
                    for (const hunk of hunks) {
                      if (scope === "working") {
                        await advanced.stageHunk(repo!, path, hunk);
                      } else {
                        await advanced.unstageHunk(repo!, path, hunk);
                      }
                    }
                    setSelectedHunks((prev) => ({ ...prev, [path]: [] }));
                  },
                }}
                lineAction={{
                  label: scope === "working" ? "Stage lines" : "Unstage lines",
                  unstage: scope === "staged",
                  onApply: async (path, hunk, lines) => {
                    for (const line of lines) {
                      if (scope === "working") {
                        await advanced.stageLine(repo!, path, hunk, line);
                      } else {
                        await advanced.unstageLine(repo!, path, hunk, line);
                      }
                    }
                    setSelectedLines((prev) => {
                      const key = path;
                      return { ...prev, [key]: { hunk, lines: [] } };
                    });
                  },
                }}
              />
            )
          ) : (
            <div className="review-empty-state">
              <div className="review-empty-icon">📝</div>
              <h3>Select a file to review</h3>
              <p className="muted">Choose a file from the list to see its changes</p>
            </div>
          )}
        </main>
      </div>

      {selectedCount > 0 && (
        <div className="review-actions-bar">
          <div className="review-actions-summary">
            <span className="review-actions-count">{selectedCount}</span>
            <span className="muted">hunks selected across {selectedFileCount} files</span>
          </div>
          <div className="review-actions-buttons">
            {scope === "working" && (
              <>
                <button onClick={handleDiscardSelected} className="danger">Discard</button>
                <button onClick={handleStageSelected} className="primary">Stage Selected</button>
              </>
            )}
            {scope === "staged" && (
              <button onClick={handleUnstageSelected} className="primary">Unstage Selected</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
