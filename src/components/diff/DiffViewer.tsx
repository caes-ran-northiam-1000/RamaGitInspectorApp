import { Fragment, useMemo, useState } from "react";
import type { FileDiff, DiffLine } from "../../types/diff";
import { diffWords, type Segment } from "../../utils/wordDiff";

interface DiffViewerProps {
  files: FileDiff[];
  /** When provided, each hunk gets a checkbox and the action button stages (or unstages) the selection. */
  hunkAction?: { label: string; unstage: boolean; onApply: (path: string, hunks: number[]) => void | Promise<void> };
  /** When provided, individual added or removed lines get checkboxes; one hunk at a time. */
  lineAction?: { label: string; unstage: boolean; onApply: (path: string, hunk: number, lines: number[]) => void | Promise<void> };
}

/** Pairs each run of removed lines with the run of added lines that follows, for word-level highlighting. */
export function pairLines(lines: DiffLine[]): Map<number, Segment[]> {
  const highlights = new Map<number, Segment[]>();
  let i = 0;
  while (i < lines.length) {
    if (lines[i].kind !== "remove") {
      i++;
      continue;
    }
    const removeStart = i;
    while (i < lines.length && lines[i].kind === "remove") i++;
    const removeEnd = i;
    const addStart = i;
    while (i < lines.length && lines[i].kind === "add") i++;
    const addEnd = i;
    const count = Math.min(removeEnd - removeStart, addEnd - addStart);
    for (let k = 0; k < count; k++) {
      const oldIndex = removeStart + k;
      const newIndex = addStart + k;
      const pair = diffWords(lines[oldIndex].text, lines[newIndex].text);
      highlights.set(oldIndex, pair.old);
      highlights.set(newIndex, pair.new);
    }
  }
  return highlights;
}

function Words({ segments, fallback }: { segments: Segment[] | undefined; fallback: string }) {
  if (!segments) return <>{fallback}</>;
  return (
    <>
      {segments.map((seg, i) =>
        seg.changed ? <mark key={i} className="word-changed">{seg.text}</mark> : <Fragment key={i}>{seg.text}</Fragment>,
      )}
    </>
  );
}

/**
 * Unified diff. Hunk indices match the backend's `diff_file` output, so a selection
 * maps directly onto `stage_hunks`. Binary files show a note instead of text.
 */
export function DiffViewer({ files, hunkAction, lineAction }: DiffViewerProps) {
  const [selected, setSelected] = useState<Record<string, number[]>>({});
  const [lineSel, setLineSel] = useState<{ path: string; hunk: number; lines: number[] } | null>(null);

  if (files.length === 0) return <p className="empty">No textual changes to show.</p>;

  const toggle = (path: string, index: number) =>
    setSelected((prev) => {
      const current = prev[path] ?? [];
      const next = current.includes(index) ? current.filter((i) => i !== index) : [...current, index];
      return { ...prev, [path]: next.sort((a, b) => a - b) };
    });

  return (
    <div style={{ display: "grid", gap: 12 }}>
      {files.map((file) => {
        const picks = selected[file.path] ?? [];
        return (
          <section key={file.path} className="diff" aria-label={`Diff for ${file.path}`}>
            <div className="hunk-header" style={{ position: "static" }}>
              <strong className="mono">{file.path}</strong>
              {file.is_new && <span className="badge ok">new file</span>}
              {file.is_deleted && <span className="badge warn">deleted</span>}
              {file.is_rename && file.old_path && <span className="badge">renamed from {file.old_path}</span>}
              {file.is_binary && <span className="badge">binary</span>}
              <span className="muted">+{file.hunks.reduce((n, h) => n + h.additions, 0)} −{file.hunks.reduce((n, h) => n + h.deletions, 0)}</span>
              <span style={{ flex: 1 }} />
              {hunkAction && file.hunks.length > 0 && (
                <button
                  className="primary"
                  disabled={picks.length === 0}
                  onClick={() => {
                    void hunkAction.onApply(file.path, picks);
                    setSelected((prev) => ({ ...prev, [file.path]: [] }));
                  }}
                >
                  {hunkAction.label} {picks.length > 0 ? `(${picks.length})` : ""}
                </button>
              )}
            </div>
            {file.is_binary && <p className="empty">Binary file. Stage or unstage the whole file instead of hunks.</p>}
            {file.hunks.map((hunk) => (
              <HunkView
                key={hunk.index}
                hunk={hunk}
                selectable={Boolean(hunkAction)}
                checked={picks.includes(hunk.index)}
                onToggle={() => toggle(file.path, hunk.index)}
                lineSelection={lineAction && lineSel && lineSel.path === file.path && lineSel.hunk === hunk.index ? lineSel.lines : null}
                onLineToggle={
                  lineAction
                    ? (i: number) =>
                        setLineSel((prev) => {
                          const base = prev && prev.path === file.path && prev.hunk === hunk.index ? prev.lines : [];
                          const lines = base.includes(i) ? base.filter((x) => x !== i) : [...base, i].sort((a, b) => a - b);
                          return { path: file.path, hunk: hunk.index, lines };
                        })
                    : undefined
                }
                lineAction={
                  lineAction && lineSel && lineSel.path === file.path && lineSel.hunk === hunk.index && lineSel.lines.length > 0
                    ? {
                        label: lineAction.label,
                        onApply: async () => {
                          await lineAction.onApply(file.path, hunk.index, lineSel.lines);
                          setLineSel(null);
                        },
                      }
                    : undefined
                }
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function HunkView({
  hunk,
  selectable,
  checked,
  onToggle,
  lineSelection,
  onLineToggle,
  lineAction,
}: {
  hunk: FileDiff["hunks"][number];
  selectable: boolean;
  checked: boolean;
  onToggle: () => void;
  lineSelection: number[] | null;
  onLineToggle?: (index: number) => void;
  lineAction?: { label: string; onApply: () => void | Promise<void> };
}) {
  const highlights = useMemo(() => pairLines(hunk.lines), [hunk.lines]);
  return (
    <div>
      <div className="hunk-header">
        {selectable && (
          <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Select hunk ${hunk.index + 1}`} />
            <span className="muted">Hunk {hunk.index + 1}</span>
          </label>
        )}
        <span className="mono muted">{hunk.header}</span>
        {lineAction && (
          <button className="primary" style={{ marginLeft: "auto" }} onClick={() => void lineAction.onApply()}>
            {lineAction.label} ({lineSelection?.length ?? 0})
          </button>
        )}
      </div>
      {hunk.lines.map((line, i) => {
        const marker = line.kind === "add" ? "+" : line.kind === "remove" ? "-" : line.kind === "no_newline" ? "\\" : " ";
        const label = line.kind === "add" ? "Added: " : line.kind === "remove" ? "Removed: " : "";
        const changeLine = line.kind === "add" || line.kind === "remove";
        return (
          <div key={i} className={`line ${line.kind}`}>
            {onLineToggle && changeLine && (
              <input
                type="checkbox"
                checked={lineSelection?.includes(i) ?? false}
                onChange={() => onLineToggle(i)}
                aria-label={`Select ${label.replace(": ", "")} line ${line.text}`}
              />
            )}
            <span aria-hidden="true">{marker}</span>
            <span className="visually-hidden-label">{label}</span>
            {line.kind === "no_newline" ? " No newline at end of file" : (
              <Words segments={highlights.get(i)} fallback={line.text} />
            )}
          </div>
        );
      })}
    </div>
  );
}
