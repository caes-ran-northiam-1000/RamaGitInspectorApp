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

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

export function RecoveryDialog() {
  const close = useDialogStore((state) => state.close);
  const repo = useSelectionStore((state) => state.repoPath);
  const retention = usePreferencesStore((state) => state.backupRetentionDays);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const queryClient = useQueryClient();
  const [names, setNames] = useState<Record<string, string>>({});
  const [prunedCount, setPrunedCount] = useState<number | null>(null);

  const backups = useQuery({
    queryKey: ["repo", repo ?? "", "backups"],
    queryFn: () => listBackups(repo!),
    enabled: Boolean(repo),
  });
  const patches = useQuery({ queryKey: ["recovery-patches"], queryFn: listRecoveryPatches });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["repo", repo ?? "", "backups"] });
    void queryClient.invalidateQueries({ queryKey: ["recovery-patches"] });
  };
  const prune = () => confirm({
    title: `Prune recovery items older than ${retention} days?`,
    description: "This permanently removes old recovery refs and saved patch files. Items inside the retention period remain available.",
    confirmLabel: "Prune old recovery items",
    typeToConfirm: "PRUNE",
    onConfirm: async () => {
      const removed = await run(() => pruneRecovery(repo!, retention));
      if (removed !== undefined) {
        setPrunedCount(removed);
        refresh();
      }
    },
  });

  return (
    <Modal title="Recovery center" onClose={close} footer={<button onClick={close}>Close</button>}>
      <p className="muted" style={{ margin: 0 }}>
        Deleted branches, dropped stashes and removed tags are kept as Git backup refs. Discarded changes are kept as local patches.
        Current retention: {retention} days.
      </p>
      {prunedCount !== null && <p className="badge ok" role="status">Pruned {prunedCount} expired recovery item{prunedCount === 1 ? "" : "s"}.</p>}

      <div className="recovery-section-heading">
        <h3 className="section-title">Backups in this repository</h3>
        <span className="muted">{backups.data?.length ?? 0} refs</span>
      </div>
      {!repo && <EmptyState>Open a repository to see its Git backups.</EmptyState>}
      {repo && backups.data?.length === 0 && <EmptyState>No recovery refs for this repository.</EmptyState>}
      {backups.error && <EmptyState>Could not read repository recovery refs.</EmptyState>}
      <ul className="list">
        {backups.data?.map((backup) => (
          <li key={backup.ref_name}>
            <span className="grow mono" title={backup.ref_name}>{backup.label}</span>
            <span className="muted" style={{ fontSize: 12 }}>{relativeTime(backup.created_unix)}</span>
            <input
              aria-label={`New branch name for ${backup.label}`}
              placeholder="restore as branch"
              value={names[backup.ref_name] ?? ""}
              onChange={(event) => setNames((previous) => ({ ...previous, [backup.ref_name]: event.target.value }))}
              style={{ width: 150 }}
            />
            <button disabled={!(names[backup.ref_name] ?? "").trim()}
              onClick={() => void run(() => restoreBackup(repo!, backup.ref_name, names[backup.ref_name].trim())).then(refresh)}>Restore</button>
            <button className="link danger" onClick={() => confirm({
              title: "Delete this backup?",
              description: "This backup can no longer be restored after it is deleted.",
              confirmLabel: "Delete backup",
              onConfirm: async () => {
                await run(() => deleteBackup(repo!, backup.ref_name));
                refresh();
              },
            })}>Delete</button>
          </li>
        ))}
      </ul>

      <div className="recovery-section-heading">
        <h3 className="section-title">Saved recovery patches</h3>
        <span className="muted">{patches.data?.length ?? 0} patches</span>
      </div>
      {patches.data?.length === 0 && <EmptyState>No saved patches.</EmptyState>}
      {patches.error && <EmptyState>Could not read saved recovery patches.</EmptyState>}
      <ul className="list">
        {patches.data?.map((patch) => (
          <li key={patch.path}>
            <span className="grow mono" title={patch.path}>{patch.file_name}</span>
            <span className="muted">{formatBytes(patch.size_bytes)}</span>
            <button disabled={!repo} onClick={() => void run(() => applyRecoveryPatch(repo!, patch.path))}>Apply to current repo</button>
          </li>
        ))}
      </ul>

      <div className="recovery-prune-row">
        <div><strong>Retention cleanup</strong><p className="muted">Remove expired backup refs and recovery patches. This action requires typing PRUNE.</p></div>
        <button className="danger" disabled={!repo} onClick={prune}>Prune expired items…</button>
      </div>
    </Modal>
  );
}
