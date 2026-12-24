import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { save } from "@tauri-apps/plugin-dialog";
import { useSelectionStore } from "../../stores/selectionStore";
import { usePreferencesStore } from "../../stores/preferencesStore";
import { useCommand } from "../../hooks/useCommand";
import { useOperationStore } from "../../stores/operationStore";
import { cancelRunning } from "../../hooks/useOperation";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { repoKey } from "../../hooks/useRepository";
import { listBackups, restoreBackup, deleteBackup } from "../../services/git-api/refs";
import { applyRecoveryPatch, listRecoveryPatches, pruneRecovery } from "../../services/git-api/recovery";
import { journalRecent, journalExport } from "../../services/git-api/repository";
import { relativeTime } from "../../utils/format";
import { EmptyState } from "../common/EmptyState";

function humanBytes(value: number) {
  if (value < 1024) return value + " B";
  if (value < 1024 * 1024) return (value / 1024).toFixed(1) + " KiB";
  return (value / (1024 * 1024)).toFixed(1) + " MiB";
}

export function OperationsPanel({ view }: { view: "recovery" | "activity" }) {
  return view === "recovery" ? <RecoveryWorkspace /> : <ActivityWorkspace />;
}

function RecoveryWorkspace() {
  const repo = useSelectionStore((s) => s.repoPath);
  const retention = usePreferencesStore((s) => s.backupRetentionDays);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [restoreNames, setRestoreNames] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const backups = useQuery({ queryKey: repoKey(repo ?? "", "backups"), queryFn: () => listBackups(repo!), enabled: Boolean(repo) });
  const patches = useQuery({ queryKey: ["recovery-patches"], queryFn: listRecoveryPatches });
  const refresh = () => {
    void backups.refetch();
    void patches.refetch();
  };
  const cleanup = () => confirm({
    title: "Prune recovery items older than " + retention + " days?",
    description: "This permanently removes expired backup references and recovery patch files. Items inside the retention period remain available.",
    confirmLabel: "Prune expired items",
    typeToConfirm: "PRUNE",
    onConfirm: async () => {
      const removed = await run(() => pruneRecovery(repo!, retention));
      if (typeof removed === "number") setMessage("Removed " + removed + " expired recovery items.");
      refresh();
    },
  });

  return (
    <section className="operations-workspace panel">
      <header className="workspace-page-header">
        <div><span className="eyebrow">SAFETY & RESTORATION</span><h1>Recovery Center</h1><p>Restore protected Git references and discarded working-tree changes.</p></div>
        <button type="button" onClick={refresh}>Refresh</button>
      </header>
      {message && <p className="inline-status" role="status">{message}</p>}
      <section className="operations-card">
        <div className="operations-card-heading"><div><h2>Repository backups</h2><p>Backup refs created before selected destructive Git operations.</p></div><span className="state-pill state-neutral">{backups.data?.length ?? 0} refs</span></div>
        {!repo && <EmptyState>Open a repository to see its Git backups.</EmptyState>}
        {backups.isLoading && <p className="muted">Reading repository backup references…</p>}
        {backups.isError && <p className="muted">Repository backups could not be loaded.</p>}
        {repo && !backups.isLoading && (backups.data ?? []).length === 0 && <EmptyState>No recovery references exist for this repository.</EmptyState>}
        <div className="recovery-record-list">
          {(backups.data ?? []).map((backup) => (
            <article className="recovery-record" key={backup.ref_name}>
              <div className="recovery-record-copy"><strong>{backup.label}</strong><code>{backup.ref_name}</code><span>{relativeTime(backup.created_unix)} · {backup.oid.slice(0, 12)}</span></div>
              <div className="recovery-record-actions">
                <input aria-label={"New branch name for " + backup.label} placeholder="Restore as branch" value={restoreNames[backup.ref_name] ?? ""} onChange={(event) => setRestoreNames((state) => ({ ...state, [backup.ref_name]: event.target.value }))} />
                <button className="primary" disabled={!repo || !(restoreNames[backup.ref_name] ?? "").trim()} onClick={async () => { await run(() => restoreBackup(repo!, backup.ref_name, restoreNames[backup.ref_name].trim())); refresh(); }}>Restore branch</button>
                <button className="danger" onClick={() => confirm({ title: "Delete this backup?", description: "This backup can no longer be restored after deletion.", confirmLabel: "Delete backup", typeToConfirm: "DELETE", onConfirm: async () => { await run(() => deleteBackup(repo!, backup.ref_name)); refresh(); } })}>Delete</button>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="operations-card">
        <div className="operations-card-heading"><div><h2>Saved recovery patches</h2><p>Local patches created when working-tree changes were discarded.</p></div><span className="state-pill state-neutral">{patches.data?.length ?? 0} patches</span></div>
        {patches.isLoading && <p className="muted">Reading saved patches…</p>}
        {patches.isError && <p className="muted">Recovery patches could not be loaded.</p>}
        {!patches.isLoading && (patches.data ?? []).length === 0 && <EmptyState>No saved recovery patches.</EmptyState>}
        <div className="recovery-record-list">
          {(patches.data ?? []).map((patch) => (
            <article className="recovery-record" key={patch.path}>
              <div className="recovery-record-copy"><strong>{patch.file_name}</strong><code>{patch.path}</code><span>{humanBytes(patch.size_bytes)}</span></div>
              <div className="recovery-record-actions"><button disabled={!repo} onClick={async () => { await run(() => applyRecoveryPatch(repo!, patch.path)); setMessage("Review the Changes workspace for the restored files before committing."); }}>Apply to current repository</button></div>
            </article>
          ))}
        </div>
      </section>

      <section className="operations-retention">
        <div><strong>Retention cleanup</strong><p>Current retention is {retention} days. Cleanup requires typing PRUNE and permanently removes expired recovery items.</p></div>
        <button className="danger" disabled={!repo} onClick={cleanup}>Prune expired items…</button>
      </section>
    </section>
  );
}

function ActivityWorkspace() {
  const run = useCommand();
  const operations = useOperationStore((state) => state.operations);
  const live = Object.values(operations).filter((item) => item.status === "running");
  const [search, setSearch] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);
  const entries = useQuery({ queryKey: ["journal"], queryFn: () => journalRecent(200), refetchInterval: 5000 });
  const visible = useMemo(() => (entries.data ?? []).filter((entry) => {
    if (failedOnly && (entry.exit_code === 0 || entry.exit_code === null)) return false;
    const searchable = [entry.repo ?? "", entry.args.join(" "), entry.summary, entry.op_id ?? ""].join(" ").toLowerCase();
    return searchable.includes(search.trim().toLowerCase());
  }), [entries.data, failedOnly, search]);
  const exportJournal = async () => {
    const destination = await save({ defaultPath: "rama-journal.jsonl", filters: [{ name: "JSON lines", extensions: ["jsonl"] }] });
    if (destination) await run(() => journalExport(destination));
  };

  return (
    <section className="operations-workspace panel">
      <header className="workspace-page-header">
        <div><span className="eyebrow">LOCAL DIAGNOSTICS</span><h1>Activity Journal</h1><p>A local, redacted record of Git commands and operation results. Entries stay on this machine.</p></div>
        <button type="button" onClick={() => void exportJournal()}>Export JSONL</button>
      </header>
      {live.length > 0 && (
        <section className="operations-card live-operations-card">
          <div className="operations-card-heading"><div><h2>Live operations</h2><p>Streaming output from the local Git engine.</p></div><span className="state-pill state-modified">{live.length} running</span></div>
          {live.map((item) => (
            <article className="live-operation-row" key={item.id}>
              <div><strong>{item.label}</strong><span>{item.lines.at(-1) ?? "Waiting for Git output…"}</span></div>
              <button className="danger" onClick={() => void cancelRunning(item.id).catch(() => undefined)}>Cancel</button>
            </article>
          ))}
        </section>
      )}
      <section className="operations-card">
        <div className="activity-filters">
          <input aria-label="Filter journal" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search repository, command, operation…" />
          <label className="activity-failed-filter"><input type="checkbox" checked={failedOnly} onChange={(event) => setFailedOnly(event.target.checked)} /> Failures only</label>
          <button type="button" onClick={() => void entries.refetch()}>Refresh</button>
        </div>
        <div className="activity-list-heading"><strong>{visible.length} entries</strong><span>Latest 200 · Refreshes every 5 seconds</span></div>
        {entries.isLoading && <EmptyState>Reading the operation journal…</EmptyState>}
        {entries.isError && <EmptyState>The local operation journal could not be read.</EmptyState>}
        {entries.data?.length === 0 && <EmptyState>No Git operations have been recorded yet.</EmptyState>}
        {entries.data && entries.data.length > 0 && visible.length === 0 && <EmptyState>No journal entries match these filters.</EmptyState>}
        <div className="activity-record-list">
          {visible.map((entry, index) => (
            <article className="activity-record" key={entry.at_unix + "-" + (entry.op_id ?? "no-op") + "-" + index}>
              <span className={entry.exit_code === 0 ? "activity-result success" : entry.exit_code === null ? "activity-result running" : "activity-result failed"} aria-hidden="true" />
              <div className="activity-record-main">
                <strong>git {entry.args.join(" ") || "operation"}</strong>
                <span>{entry.repo ?? "Application operation"}</span>
                <p>{entry.summary || "No additional summary was recorded."}</p>
              </div>
              <div className="activity-record-meta">
                <span>{entry.exit_code === 0 ? "Success" : entry.exit_code === null ? "Running" : "Exit " + entry.exit_code}</span>
                <span>{new Date(entry.at_unix * 1000).toLocaleString()}</span>
                <span>{entry.duration_ms} ms</span>
              </div>
            </article>
          ))}
        </div>
        <p className="operations-footnote">Arguments and output summaries are redacted by the local Git engine. The in-app view is bounded to the latest 200 entries; export writes the full JSONL journal.</p>
      </section>
    </section>
  );
}
