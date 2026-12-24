import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useRemotes, useStatus, repoKey } from "../../hooks/useRepository";
import { useOperation } from "../../hooks/useOperation";
import { pushForceWithLease } from "../../services/git-api/advanced";
import { listBranches } from "../../services/git-api/refs";
import { Modal } from "../common/Modal";
import { t } from "../../i18n";

/**
 * Force push that only succeeds if the remote is still where we last saw it.
 * The user must type the branch name, and the remote tip is backed up first.
 */
export function ForcePushDialog() {
  const repo = useSelectionStore((s) => s.repoPath);
  const close = useDialogStore((s) => s.close);
  const operation = useOperation();
  const status = useStatus(repo);
  const remotes = useRemotes(repo);
  const branches = useQuery({ queryKey: repoKey(repo ?? "", "branches"), queryFn: () => listBranches(repo!), enabled: Boolean(repo) });
  const [typed, setTyped] = useState("");
  const [selectedRemote, setSelectedRemote] = useState("");
  const [selectedRemote, setSelectedRemote] = useState("");
  const [backup, setBackup] = useState<string | null>(null);

  const branch = status.data?.branch.head ?? null;
  const remote = selectedRemote || remotes.data?.[0]?.name || "origin";
  const tracking = branches.data?.find((b) => b.is_remote && b.full_name === `refs/remotes/${remote}/${branch}`);
  const ready = Boolean(branch && tracking && typed === branch);

  return (
    <Modal
      title={t("forcePush.title")}
      onClose={close}
      footer={
        <>
          <button onClick={close}>{backup ? "Done" : "Cancel"}</button>
          {!backup && (
            <button
              className="danger"
              disabled={!ready}
              onClick={async () => {
                const result = { backup: null as string | null };
                const ok = await operation(`Force push ${branch}`, async (opId) => {
                  result.backup = await pushForceWithLease(repo!, remote, branch!, branch!, tracking!.oid, opId);
                });
                if (ok) setBackup(result.backup);
              }}
            >
              Force push
            </button>
          )}
        </>
      }
    >
      {!branch && <p className="empty">You are not on a branch. Check out a branch to force push it.</p>}
      {branch && !backup && (
        <div className="form">
          <label>
            Push to remote
            <select aria-label="Force-push remote" value={remote} onChange={(event) => setSelectedRemote(event.target.value)}>
              {(remotes.data ?? []).map((item) => <option key={item.name} value={item.name}>{item.name}</option>)}
            </select>
          </label>
          {!tracking ? (
            <p className="empty">No remote copy of {remote}/{branch} is known. Fetch this remote first, then reopen Force Push.</p>
          ) : (
            <>
              <p style={{ margin: 0 }}>
                This replaces <strong>{remote}/{branch}</strong> with your local <strong>{branch}</strong>. Other people's commits on that remote branch will be removed.
              </p>
              <p className="muted" style={{ margin: 0 }}>
                The push is refused if the remote branch changed since your last fetch. Its current commit is saved as a backup first.
              </p>
              <label>
                Type <span className="mono">{branch}</span> to confirm
                <input aria-label="Confirm branch name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </label>
            </>
          )}
        </div>
      )}
      {backup && (
        <div className="form">
          <p style={{ margin: 0 }}>Force push complete.</p>
          <p className="muted" style={{ margin: 0 }}>
            The previous remote commit is kept at <span className="mono">{backup}</span>. Restore it from Recovery if needed.
          </p>
        </div>
      )}
    </Modal>
  );
}

