import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore, type FileSelection } from "../../stores/selectionStore";
import { useStatus, repoKey } from "../../hooks/useRepository";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { diffFile, discardFile, stagePaths, stageHunks, unstagePaths } from "../../services/git-api/status";
import { createCommit } from "../../services/git-api/commits";
import { stashPaths, stageLines } from "../../services/git-api/advanced";
import { useDialogStore } from "../../stores/dialogStore";
import { DiffViewer } from "../diff/DiffViewer";
import { OperationBanner } from "./OperationBanner";
import { EmptyState } from "../common/EmptyState";
import type { EntryRecord } from "../../types/status";

function kindLabel(entry: EntryRecord, staged: boolean): string {
  const kind = staged ? entry.staged : entry.unstaged;
  if (entry.untracked) return "untracked";
  return kind ? kind.replace("_", " ") : "";
}

export function WorkingPanel() {
  const repo = useSelectionStore((s) => s.repoPath);
  const file = useSelectionStore((s) => s.file);
  const selectFile = useSelectionStore((s) => s.selectFile);
  const status = useStatus(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const showDialog = useDialogStore((s) => s.show);
  const [message, setMessage] = useState("");
  const [amend, setAmend] = useState(false);

  const diff = useQuery({
    queryKey: repoKey(repo ?? "", "diff", file?.path ?? "", String(file?.staged ?? "")),
    queryFn: () => diffFile(repo!, file!.path, file!.staged),
    enabled: Boolean(repo && file),
  });

  const unstagedPaths = useMemo(
    () => [...(status.data?.unstaged ?? []), ...(status.data?.untracked ?? [])].map((e) => e.path),
    [status.data],
  );

  if (!repo) return null;
  if (status.isLoading) return <EmptyState>Reading status…</EmptyState>;
  if (status.error) return <EmptyState>Status could not be read. Use Refresh or reopen the repository.</EmptyState>;
  const snap = status.data!;
  const inProgress = Object.values(snap.in_progress).some(Boolean);

  const Row = ({ entry, staged }: { entry: EntryRecord; staged: boolean }) => {
    const selected = file?.path === entry.path && file?.staged === staged;
    const select: FileSelection = { path: entry.path, staged };
    return (
      <li className={selected ? "selected" : undefined}>
        <button className="link grow" style={{ textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} onClick={() => selectFile(select)} aria-pressed={selected}>
          {entry.path}
        </button>
        <span className="badge">{kindLabel(entry, staged)}</span>
        {staged ? (
          <button className="link" onClick={() => void run(() => unstagePaths(repo, [entry.path]))}>Unstage</button>
        ) : (
          <>
            <button className="link" onClick={() => void run(() => stagePaths(repo, [entry.path]))}>Stage</button>
            <button className="link" onClick={() => void run(() => stashPaths(repo, `Stash ${entry.path}`, [entry.path]))}>Stash</button>
          </>
        )}
      </li>
    );
  };

  return (
    <div className="two-pane panel">
      <div className="pane" aria-label="Changed files">
        {inProgress && <OperationBanner />}
        {snap.conflicted.length > 0 && (
          <button className="primary" style={{ marginBottom: 10 }} onClick={() => showDialog("conflicts")}>Open conflict assistant…</button>
        )}
        {snap.conflicted.length > 0 && (
          <>
            <h3 className="section-title">Conflicts</h3>
            <ul className="list">{snap.conflicted.map((e) => <li key={e.path}><span className="grow">{e.path}</span><span className="badge warn">conflict</span></li>)}</ul>
          </>
        )}
        <h3 className="section-title">Staged ({snap.staged.length})</h3>
        {snap.staged.length === 0 && <EmptyState>Nothing staged.</EmptyState>}
        <ul className="list">{snap.staged.map((e) => <Row key={`s-${e.path}`} entry={e} staged />)}</ul>

        <h3 className="section-title">Unstaged ({snap.unstaged.length + snap.untracked.length})</h3>
        <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
          <button disabled={unstagedPaths.length === 0} onClick={() => void run(() => stagePaths(repo, unstagedPaths))}>Stage all</button>
          <button disabled={snap.staged.length === 0} onClick={() => void run(() => unstagePaths(repo, snap.staged.map((e) => e.path)))}>Unstage all</button>
        </div>
        {snap.unstaged.length + snap.untracked.length === 0 && <EmptyState>No unstaged changes.</EmptyState>}
        <ul className="list">
          {snap.unstaged.map((e) => <Row key={`u-${e.path}`} entry={e} staged={false} />)}
          {snap.untracked.map((e) => <Row key={`n-${e.path}`} entry={e} staged={false} />)}
        </ul>
      </div>

      <div className="pane" aria-label="Diff and commit">
        {file ? (
          <>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
              <strong className="mono">{file.path}</strong>
              <span className="badge">{file.staged ? "staged" : "unstaged"}</span>
              <span style={{ flex: 1 }} />
              {!file.staged && (
                <button
                  className="danger"
                  onClick={() => confirm({
                    title: `Discard changes to ${file.path}?`,
                    description: "The changes are saved as a recovery patch first, so they can be applied again from Recovery.",
                    confirmLabel: "Discard changes",
                    onConfirm: async () => { await run(() => discardFile(repo, file.path)); selectFile(null); },
                  })}
                >
                  Discard
                </button>
              )}
            </div>
            {diff.isLoading && <EmptyState>Loading diff…</EmptyState>}
            {diff.data && (
              <DiffViewer
                files={diff.data}
                hunkAction={
                  file.staged
                    ? { label: "Unstage selected hunks", unstage: true, onApply: (path, hunks) => run(() => stageHunks(repo, path, hunks, true)).then(() => undefined) }
                    : { label: "Stage selected hunks", unstage: false, onApply: (path, hunks) => run(() => stageHunks(repo, path, hunks, false)).then(() => undefined) }
                }
                lineAction={{
                  label: file.staged ? "Unstage selected lines" : "Stage selected lines",
                  unstage: file.staged,
                  onApply: (path, hunk, lines) => run(() => stageLines(repo, path, hunk, lines, file.staged)).then(() => undefined),
                }}
              />
            )}
          </>
        ) : (
          <EmptyState>Select a file to see its changes.</EmptyState>
        )}

        <section className="commit-composer" style={{ marginTop: 16 }} aria-label="Commit">
          <h3 className="section-title">Commit</h3>
          <textarea
            aria-label="Commit message"
            placeholder={"Summary (72 characters or fewer)\n\nOptional body"}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
          />
          <div className="row" style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={amend} onChange={(e) => setAmend(e.target.checked)} /> Amend last commit
            </label>
            <span style={{ flex: 1 }} />
            <span className="muted">{message.split("\n")[0]?.length ?? 0}/72</span>
            <button
              className="primary"
              disabled={!message.trim() || (!amend && snap.staged.length === 0)}
              onClick={() => {
                const submit = async () => {
                  const head = await run(() => createCommit(repo, message, amend));
                  if (head) setMessage("");
                };
                if (amend) {
                  confirm({
                    title: "Amend the last commit?",
                    description: "Amending rewrites the most recent commit. If it was already pushed, you will need to force push, which this app does not do for you.",
                    confirmLabel: "Amend",
                    onConfirm: submit,
                  });
                } else {
                  void submit();
                }
              }}
            >
              {amend ? "Amend" : "Commit"}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
