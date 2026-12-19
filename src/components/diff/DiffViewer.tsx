import { Fragment, useMemo, useState } from "react";
import type { FileDiff, DiffLine } from "../../types/diff";
import { diffWords, type Segment } from "../../utils/wordDiff";

interface DiffViewerProps {
  files: FileDiff[];
  hunkAction?: { label: string; unstage: boolean; onApply: (path: string, hunks: number[]) => void | Promise<void> };
  lineAction?: { label: string; unstage: boolean; onApply: (path: string, hunk: number, lines: number[]) => void | Promise<void> };
}
type DiffLayout = "unified" | "split";
type IndexedLine = { line: DiffLine; index: number };
type AlignedLine = { old: IndexedLine | null; next: IndexedLine | null };

export function pairLines(lines: DiffLine[]): Map<number, Segment[]> {
  const highlights = new Map<number, Segment[]>();
  let index = 0;
  while (index < lines.length) {
    if (lines[index].kind !== "remove") { index++; continue; }
    const removeStart = index;
    while (index < lines.length && lines[index].kind === "remove") index++;
    const removeEnd = index;
    const addStart = index;
    while (index < lines.length && lines[index].kind === "add") index++;
    const addEnd = index;
    const count = Math.min(removeEnd - removeStart, addEnd - addStart);
    for (let offset = 0; offset < count; offset++) {
      const oldIndex = removeStart + offset;
      const newIndex = addStart + offset;
      const pair = diffWords(lines[oldIndex].text, lines[newIndex].text);
      highlights.set(oldIndex, pair.old);
      highlights.set(newIndex, pair.new);
    }
  }
  return highlights;
}

/** Aligns each changed block by row so context and replacement lines stay vertically synchronized. */
function alignHunkLines(lines: DiffLine[]): AlignedLine[] {
  const rows: AlignedLine[] = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (line.kind === "context") {
      const item = { line, index };
      rows.push({ old: item, next: item });
      index++;
      continue;
    }
    if (line.kind === "no_newline") {
      index++;
      continue;
    }

    const removed: IndexedLine[] = [];
    const added: IndexedLine[] = [];
    while (index < lines.length && lines[index].kind !== "context" && lines[index].kind !== "no_newline") {
      const current = lines[index];
      const item = { line: current, index };
      if (current.kind === "remove") removed.push(item);
      else if (current.kind === "add") added.push(item);
      index++;
    }
    const count = Math.max(removed.length, added.length);
    for (let row = 0; row < count; row++) {
      rows.push({ old: removed[row] ?? null, next: added[row] ?? null });
    }
  }
  return rows;
}

function Words({ segments, fallback }: { segments: Segment[] | undefined; fallback: string }) {
  if (!segments) return <>{fallback}</>;
  return <>{segments.map((segment, index) => segment.changed
    ? <mark key={index} className="word-changed">{segment.text}</mark>
    : <Fragment key={index}>{segment.text}</Fragment>)}</>;
}

export function DiffViewer({ files, hunkAction, lineAction }: DiffViewerProps) {
  const [layout, setLayout] = useState<DiffLayout>("unified");
  const [selected, setSelected] = useState<Record<string, number[]>>({});
  const [lineSel, setLineSel] = useState<{ path: string; hunk: number; lines: number[] } | null>(null);

  const toggleHunk = (path: string, index: number) => setSelected((previous) => {
    const current = previous[path] ?? [];
    const next = current.includes(index) ? current.filter((item) => item !== index) : [...current, index];
    return { ...previous, [path]: next.sort((a, b) => a - b) };
  });
  const toggleLine = (path: string, hunk: number, index: number) => setLineSel((previous) => {
    const current = previous?.path === path && previous.hunk === hunk ? previous.lines : [];
    const next = current.includes(index) ? current.filter((item) => item !== index) : [...current, index];
    return { path, hunk, lines: next.sort((a, b) => a - b) };
  });

  if (files.length === 0) return <p className="empty">No textual changes to show.</p>;
  return (
    <div style={{ display: "grid", gap: 10 }}>
      <div className="diff-toolbar" role="group" aria-label="Diff layout">
        <button aria-pressed={layout === "unified"} onClick={() => setLayout("unified")}>Unified</button>
        <button aria-pressed={layout === "split"} onClick={() => setLayout("split")}>Side by side</button>
      </div>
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
              <span className="muted">+{file.hunks.reduce((total, hunk) => total + hunk.additions, 0)} −{file.hunks.reduce((total, hunk) => total + hunk.deletions, 0)}</span>
              <span style={{ flex: 1 }} />
              {hunkAction && file.hunks.length > 0 && (
                <button className="primary" disabled={picks.length === 0} onClick={async () => {
                  await hunkAction.onApply(file.path, picks);
                  setSelected((previous) => ({ ...previous, [file.path]: [] }));
                }}>
                  {hunkAction.label} {picks.length > 0 ? `(${picks.length})` : ""}
                </button>
              )}
            </div>
            {file.is_binary && <p className="empty">Binary file. Stage or unstage the whole file instead of hunks.</p>}
            {!file.is_binary && file.hunks.map((hunk) => (
              <HunkView
                key={hunk.index}
                path={file.path}
                hunk={hunk}
                layout={layout}
                selectable={Boolean(hunkAction)}
                checked={picks.includes(hunk.index)}
                onToggle={() => toggleHunk(file.path, hunk.index)}
                lineSelection={lineSel?.path === file.path && lineSel.hunk === hunk.index ? lineSel.lines : null}
                onLineToggle={lineAction ? (lineIndex) => toggleLine(file.path, hunk.index, lineIndex) : undefined}
                lineAction={lineAction && lineSel?.path === file.path && lineSel.hunk === hunk.index && lineSel.lines.length > 0
                  ? { label: lineAction.label, onApply: async () => {
                      await lineAction.onApply(file.path, hunk.index, lineSel.lines);
                      setLineSel(null);
                    } }
                  : undefined}
              />
            ))}
          </section>
        );
      })}
    </div>
  );
}

function HunkView({ path, hunk, layout, selectable, checked, onToggle, lineSelection, onLineToggle, lineAction }: {
  path: string;
  hunk: FileDiff["hunks"][number];
  layout: DiffLayout;
  selectable: boolean;
  checked: boolean;
  onToggle: () => void;
  lineSelection: number[] | null;
  onLineToggle?: (index: number) => void;
  lineAction?: { label: string; onApply: () => void | Promise<void> };
}) {
  const highlights = useMemo(() => pairLines(hunk.lines), [hunk.lines]);
  const aligned = useMemo(() => alignHunkLines(hunk.lines), [hunk.lines]);
  const renderLine = (line: DiffLine, index: number, side: "old" | "new" | "unified") => {
    const number = side === "new" ? line.new_no : line.old_no;
    const changed = line.kind === "add" || line.kind === "remove";
    return (
      <div key={index} className={`line ${line.kind}`}>
        {onLineToggle && changed && (
          <input type="checkbox" checked={lineSelection?.includes(index) ?? false}
            onChange={() => onLineToggle(index)}
            aria-label={`Select ${line.kind === "add" ? "added" : "removed"} line ${line.text}`} />
        )}
        {side !== "unified" && <span className="diff-line-number">{number ?? ""}</span>}
        {side === "unified" && <><span className="diff-line-number">{line.old_no ?? ""}</span><span className="diff-line-number">{line.new_no ?? ""}</span></>}
        <span aria-hidden="true">{line.kind === "add" ? "+" : line.kind === "remove" ? "−" : line.kind === "no_newline" ? "\\" : " "}</span>
        <Words segments={highlights.get(index)} fallback={line.text} />
      </div>
    );
  };

  return (
    <div aria-label={`Hunk ${hunk.index + 1} in ${path}`}>
      <div className="hunk-header">
        {selectable && <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={checked} onChange={onToggle} aria-label={`Select hunk ${hunk.index + 1}`} />
          <span className="muted">Hunk {hunk.index + 1}</span>
        </label>}
        <span className="mono muted">{hunk.header}</span>
        {lineAction && <button className="primary" style={{ marginLeft: "auto" }} onClick={() => void lineAction.onApply()}>
          {lineAction.label} ({lineSelection?.length ?? 0})
        </button>}
      </div>
      {layout === "unified" ? hunk.lines.map((line, index) => line.kind === "no_newline"
        ? <div key={index} className="line no_newline">No newline at end of file</div>
        : renderLine(line, index, "unified")) : (
        <div className="diff-side-by-side">
          <div className="diff-side">
            <div className="diff-side-title">Previous</div>
            {aligned.map((row, index) => row.old
              ? renderLine(row.old.line, row.old.index, "old")
              : <div className="diff-empty-line" aria-hidden="true" key={index} />)}
          </div>
          <div className="diff-side">
            <div className="diff-side-title">Working</div>
            {aligned.map((row, index) => row.next
              ? renderLine(row.next.line, row.next.index, "new")
              : <div className="diff-empty-line" aria-hidden="true" key={index} />)}
          </div>
        </div>
      )}
    </div>
  );
}
