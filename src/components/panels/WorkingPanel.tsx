import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore, type FileSelection } from "../../stores/selectionStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { useStatus, repoKey } from "../../hooks/useRepository";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { diffFile, discardFile, stagePaths, stageHunks, unstagePaths } from "../../services/git-api/status";
import { readRepositoryFile } from "../../services/git-api/files";
import { createCommit } from "../../services/git-api/commits";
import { stashHunks, stashPaths, stageLines } from "../../services/git-api/advanced";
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
  const repo = useSelectionStore((state) => state.repoPath);
  const file = useSelectionStore((state) => state.file);
  const selectFile = useSelectionStore((state) => state.selectFile);
  const setHistoryPath = useSelectionStore((state) => state.setHistoryPath);
  const setMode = useLayoutStore((state) => state.setMode);
  const status = useStatus(repo);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const showDialog = useDialogStore((state) => state.show);
  const [message, setMessage] = useState("");
  const [amend, setAmend] = useState(false);

  const diff = useQuery({
    queryKey: repoKey(repo ?? "", "diff", file?.path ?? "", String(file?.staged ?? "")),
    queryFn: () => diffFile(repo!, file!.path, file!.staged),
    enabled: Boolean(repo && file),
  });
  const preview = useQuery({
    queryKey: repoKey(repo ?? "", "file-preview", file?.path ?? ""),
    queryFn: () => readRepositoryFile(repo!, file!.path),
    enabled: Boolean(repo && file && diff.data && diff.data.length === 0),
  });

  const unstagedPaths = useMemo(
    () => [...(status.data?.unstaged ?? []), ...(status.data?.untracked ?? [])].map((entry) => entry.path),
    [status.data],
  );

  if (!repo) return null;
  if (status.isLoading) return <EmptyState>Reading status…</EmptyState>;
  if (status.error) return <EmptyState>Status could not be read. Use Refresh or reopen the repository.</EmptyState>;
  const snap = status.data!;
  const inProgress = Object.values(snap.in_progress).some(Boolean);

  const Row = ({ entry, staged }: { entry: EntryRecord; staged: boolean }) => {
    const selected = file?.path === entry.path && file?.staged === staged;
    const selection: FileSelection = { path: entry.path, staged };
    return (
      <li className={selected ? "selected" : undefined}>
        <button className="link grow" style={{ textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
          onClick={() => selectFile(selection)} aria-pressed={selected}>{entry.path}</button>
        <span className="badge">{kindLabel(entry, staged)}</span>
        {staged ? <button className="link" onClick={() => void run(() => unstagePaths(repo, [entry.path]))}>Unstage</button> : (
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
        {snap.conflicted.length > 0 && <button className="primary" style={{ marginBottom: 10 }} onClick={() => showDialog("conflicts")}>Open conflict assistant…</button>}
        {snap.conflicted.length > 0 && <>
          <h3 className="section-title">Conflicts</h3>
          <ul className="list">{snap.conflicted.map((entry) => <li key={entry.path}><span className="grow">{entry.path}</span><span className="badge warn">conflict</span></li>)}</ul>
        </>}
        <h3 className="section-title">Staged ({snap.staged.length})</h3>
        {snap.staged.length === 0 && <EmptyState>Nothing staged.</EmptyState>}
        <ul className="list">{snap.staged.map((entry) => <Row key={`s-${entry.path}`} entry={entry} staged />)}</ul>
        <h3 className="section-title">Unstaged ({snap.unstaged.length + snap.untracked.length})</h3>
        <div style={{ display: "flex", gap: 6, marginBottom: 6 }}>
          <button disabled={unstagedPaths.length === 0} onClick={() => void run(() => stagePaths(repo, unstagedPaths))}>Stage all</button>
          <button disabled={snap.staged.length === 0} onClick={() => void run(() => unstagePaths(repo, snap.staged.map((entry) => entry.path)))}>Unstage all</button>
        </div>
        {snap.unstaged.length + snap.untracked.length === 0 && <EmptyState>No unstaged changes.</EmptyState>}
        <ul className="list">
          {snap.unstaged.map((entry) => <Row key={`u-${entry.path}`} entry={entry} staged={false} />)}
          {snap.untracked.map((entry) => <Row key={`n-${entry.path}`} entry={entry} staged={false} />)}
        </ul>
      </div>

      <div className="pane" aria-label="Diff, file preview and commit">
        {file ? <>
          <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
            <strong className="mono">{file.path}</strong>
            <span className="badge">{file.staged ? "staged" : "working tree"}</span>
            <button className="link" onClick={() => { setHistoryPath(file.path); setMode("history"); }}>File history &amp; blame</button>
            <span style={{ flex: 1 }} />
            {!file.staged && snap.unstaged.some((entry) => entry.path === file.path || entry.orig_path === file.path) && (
              <button className="danger" onClick={() => confirm({
                title: `Discard changes to ${file.path}?`,
                description: "The changes are saved as a recovery patch first, so they can be applied again from Recovery.",
                confirmLabel: "Discard changes",
                onConfirm: async () => { await run(() => discardFile(repo, file.path)); selectFile(null); },
              })}>Discard</button>
            )}
          </div>
          {diff.isLoading && <EmptyState>Loading diff…</EmptyState>}
          {diff.error && <EmptyState>Could not load diff. {diff.error instanceof Error ? diff.error.message : 'Try selecting the file again.'}</EmptyState>}
          {diff.data && diff.data.length > 0 && <DiffViewer
            files={diff.data}
            autoExpand={true}
            hunkAction={file.staged
              ? { label: "Unstage selected hunks", unstage: true, onApply: (path, hunks) => run(() => stageHunks(repo, path, hunks, true)).then(() => undefined) }
              : { label: "Stage selected hunks", unstage: false, onApply: (path, hunks) => run(() => stageHunks(repo, path, hunks, false)).then(() => undefined) }}
            hunkSecondaryAction={!file.staged
              ? { label: "Stash selected hunks", onApply: async (path, hunks) => { await run(() => advanced.stashHunks(repo, path, hunks)); } }
              : undefined}
            lineAction={{
              label: file.staged ? "Unstage selected lines" : "Stage selected lines",
              unstage: file.staged,
              onApply: (path, hunk, lines) => run(() => stageLines(repo, path, hunk, lines, file.staged)).then(() => undefined),
            }}
          />}
          {diff.data?.length === 0 && (preview.isLoading ? <EmptyState>Loading file preview…</EmptyState> :
            preview.data && <div className="file-preview" aria-label={`Preview of ${file.path}`}>
              {preview.data.is_binary ? <p className="empty">Binary file · {(preview.data.size / 1024).toFixed(1)} KB</p> :
                <pre>{preview.data.content ?? ""}</pre>}
              {preview.data.truncated && <div className="file-preview-notice">Preview limited to the first 1 MB of this file.</div>}
            </div>)}
        </> : <EmptyState>Select a file from the explorer or changes list to inspect it.</EmptyState>}

        <section className="commit-composer" style={{ marginTop: 16 }} aria-label="Commit">
          <h3 className="section-title">Commit</h3>
          <textarea aria-label="Commit message" placeholder={"Summary (72 characters or fewer)\n\nOptional body"} value={message} onChange={(event) => setMessage(event.target.value)} />
          <div className="row" style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 6 }}>
            <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
              <input type="checkbox" checked={amend} onChange={(event) => setAmend(event.target.checked)} /> Amend last commit
            </label>
            <span style={{ flex: 1 }} />
            <span className="muted">{message.split("\n")[0]?.length ?? 0}/72</span>
            <button className="primary" disabled={!message.trim() || (!amend && snap.staged.length === 0)} onClick={() => {
              const submit = async () => {
                const head = await run(() => createCommit(repo, message, amend));
                if (head) setMessage("");
              };
              if (amend) confirm({
                title: "Amend the last commit?",
                description: "Amending rewrites the most recent commit. If it was already pushed, you will need to force push, which this app does not do for you.",
                confirmLabel: "Amend", onConfirm: submit,
              });
              else void submit();
            }}>{amend ? "Amend" : "Commit"}</button>
          </div>
        </section>
      </div>
    </div>
  );
}
