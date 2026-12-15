import { useQuery } from "@tanstack/react-query";
import { save } from "@tauri-apps/plugin-dialog";
import { useDialogStore } from "../../stores/dialogStore";
import { journalRecent, journalExport } from "../../services/git-api/repository";
import { useCommand } from "../../hooks/useCommand";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";

/** Every Git command the app ran, with redacted arguments. Stays on this machine. */
export function JournalDialog() {
  const close = useDialogStore((s) => s.close);
  const run = useCommand();
  const entries = useQuery({ queryKey: ["journal"], queryFn: () => journalRecent(200), refetchInterval: 5_000 });

  return (
    <Modal
      title="Operation journal"
      onClose={close}
      footer={
        <>
          <button onClick={async () => {
            const destination = await save({ defaultPath: "rama-journal.jsonl", filters: [{ name: "JSON lines", extensions: ["jsonl"] }] });
            if (destination) await run(() => journalExport(destination));
          }}>Export…</button>
          <button onClick={close}>Close</button>
        </>
      }
    >
      <p className="muted" style={{ margin: 0 }}>Every Git command the app ran. Credentials are redacted. Nothing is sent anywhere.</p>
      {entries.data?.length === 0 && <EmptyState>Nothing has run yet.</EmptyState>}
      <ul className="list mono" style={{ fontSize: 12 }}>
        {entries.data?.map((e, i) => (
          <li key={`${e.at_unix}-${i}`} style={{ alignItems: "flex-start", flexDirection: "column" }}>
            <span>git {e.args.join(" ")}</span>
            <span className="muted">exit {e.exit_code ?? "–"} · {e.duration_ms} ms{e.summary ? ` · ${e.summary}` : ""}</span>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
