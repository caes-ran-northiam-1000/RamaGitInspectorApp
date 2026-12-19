import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { save } from "@tauri-apps/plugin-dialog";
import { useDialogStore } from "../../stores/dialogStore";
import { journalRecent, journalExport } from "../../services/git-api/repository";
import { useCommand } from "../../hooks/useCommand";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";

/** Every Git command the app ran, with redacted arguments. Stays on this machine. */
export function JournalDialog() {
  const close = useDialogStore((state) => state.close);
  const run = useCommand();
  const [search, setSearch] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);
  const entries = useQuery({
    queryKey: ["journal"],
    queryFn: () => journalRecent(200),
    refetchInterval: 5_000,
  });
  const visible = useMemo(() => (entries.data ?? []).filter((entry) => {
    if (failedOnly && entry.exit_code === 0) return false;
    const searchable = [
      entry.repo ?? "",
      entry.args.join(" "),
      entry.summary,
      entry.op_id ?? "",
    ].join(" ").toLowerCase();
    return searchable.includes(search.trim().toLowerCase());
  }), [entries.data, failedOnly, search]);

  return (
    <Modal
      title="Operation journal"
      onClose={close}
      footer={
        <>
          <button onClick={async () => {
            const destination = await save({
              defaultPath: "rama-journal.jsonl",
              filters: [{ name: "JSON lines", extensions: ["jsonl"] }],
            });
            if (destination) await run(() => journalExport(destination));
          }}>Export full journal…</button>
          <button onClick={close}>Close</button>
        </>
      }
    >
      <p className="muted" style={{ margin: 0 }}>A local record of Git commands and operation results. Credentials are redacted; nothing is sent anywhere. The in-app view shows the latest 200 entries.</p>
      <div className="journal-filter-row">
        <label>Filter commands<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Repository, command, operation…" /></label>
        <label className="check-field"><input type="checkbox" checked={failedOnly} onChange={(event) => setFailedOnly(event.target.checked)} /> Failures only</label>
      </div>
      <p className="muted">{visible.length} of {entries.data?.length ?? 0} recent entries</p>
      {entries.isLoading && <EmptyState>Reading the operation journal…</EmptyState>}
      {entries.data?.length === 0 && <EmptyState>Nothing has run yet.</EmptyState>}
      {entries.data && entries.data.length > 0 && visible.length === 0 && <EmptyState>No journal entries match these filters.</EmptyState>}
      <ul className="list mono journal-entries">
        {visible.map((entry, index) => (
          <li key={`${entry.at_unix}-${entry.op_id ?? "no-op"}-${index}`} className="journal-entry">
            <div className="journal-command-line">
              <strong>git {entry.args.join(" ")}</strong>
              <span className={entry.exit_code === 0 ? "badge ok" : entry.exit_code === null ? "badge" : "badge danger"}>
                {entry.exit_code === 0 ? "success" : entry.exit_code === null ? "running" : `exit ${entry.exit_code}`}
              </span>
            </div>
            {entry.repo && <span className="muted journal-repo" title={entry.repo}>{entry.repo}</span>}
            <span className="muted">{new Date(entry.at_unix * 1000).toLocaleString()} · {entry.duration_ms} ms{entry.summary ? ` · ${entry.summary}` : ""}</span>
            {entry.op_id && <span className="muted">Operation {entry.op_id}</span>}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
