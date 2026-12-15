import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useDialogStore } from "../../stores/dialogStore";
import { usePreferencesStore } from "../../stores/preferencesStore";
import { useSelectionStore } from "../../stores/selectionStore";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { listBackups, restoreBackup, deleteBackup } from "../../services/git-api/refs";
import { listRecoveryPatches, applyRecoveryPatch, pruneRecovery } from "../../services/git-api/recovery";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";
import { relativeTime } from "../../utils/format";

export function RecoveryDialog() {
  const close = useDialogStore((s) => s.close);
  const repo = useSelectionStore((s) => s.repoPath);
  const retention = usePreferencesStore((s) => s.backupRetentionDays);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const queryClient = useQueryClient();
  const [names, setNames] = useState<Record<string, string>>({});

  const backups = useQuery({ queryKey: ["repo", repo ?? "", "backups"], queryFn: () => listBackups(repo!), enabled: Boolean(repo) });
  const patches = useQuery({ queryKey: ["recovery-patches"], queryFn: listRecoveryPatches });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ["repo", repo ?? "", "backups"] });

  return (
    <Modal title="Recovery" onClose={close} footer={<button onClick={close}>Close</button>}>
      <p className="muted" style={{ margin: 0 }}>
        Deleted branches, dropped stashes and removed tags are kept as backups. Discarded changes are kept as patches.
        Items older than {retention} days are removed when you prune.
      </p>

      <h3 className="section-title">Backups in this repository</h3>
      {!repo && <EmptyState>Open a repository to see its backups.</EmptyState>}
      {repo && backups.data?.length === 0 && <EmptyState>No backups.</EmptyState>}
      <ul className="list">
        {backups.data?.map((b) => (
          <li key={b.ref_name}>
            <span className="grow mono" title={b.ref_name}>{b.label}</span>
            <span className="muted" style={{ fontSize: 12 }}>{relativeTime(b.created_unix)}</span>
            <input
              aria-label={`New branch name for ${b.label}`}
              placeholder="restore as branch"
              value={names[b.ref_name] ?? ""}
              onChange={(e) => setNames((prev) => ({ ...prev, [b.ref_name]: e.target.value }))}
              style={{ width: 150 }}
            />
            <button
              disabled={!(names[b.ref_name] ?? "").trim()}
              onClick={() => void run(() => restoreBackup(repo!, b.ref_name, names[b.ref_name].trim())).then(refresh)}
            >
              Restore
            </button>
            <button className="link danger" onClick={() => confirm({
              title: "Delete this backup?",
              description: "This backup can no longer be restored after it is deleted.",
              confirmLabel: "Delete backup",
              onConfirm: async () => { await run(() => deleteBackup(repo!, b.ref_name)); refresh(); },
            })}>Delete</button>
          </li>
        ))}
      </ul>

      <h3 className="section-title">Saved patches</h3>
      {patches.data?.length === 0 && <EmptyState>No saved patches.</EmptyState>}
      <ul className="list">
        {patches.data?.map((p) => (
          <li key={p.path}>
            <span className="grow mono" title={p.path}>{p.file_name}</span>
            <button disabled={!repo} onClick={() => void run(() => applyRecoveryPatch(repo!, p.path))}>Apply to current repo</button>
          </li>
        ))}
      </ul>

      <div style={{ marginTop: 14 }}>
        <button disabled={!repo} onClick={() => void run(() => pruneRecovery(repo!, retention)).then(refresh)}>
          Prune items older than {retention} days
        </button>
      </div>
    </Modal>
  );
}
