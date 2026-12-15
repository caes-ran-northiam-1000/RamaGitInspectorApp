import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { repoKey } from "../../hooks/useRepository";
import {
  operationContinue,
  operationSkip,
  operationStatus,
  type OperationStatus,
} from "../../services/git-api/advanced";
import { abortInProgress } from "../../services/git-api/refs";

const LABEL: Record<NonNullable<OperationStatus["kind"]>, string> = {
  merge: "A merge",
  rebase: "A rebase",
  cherry_pick: "A cherry-pick",
  revert: "A revert",
};

/**
 * Shown while a merge, rebase, cherry-pick or revert is paused. Continue stays
 * disabled until every conflict is resolved, so nothing half-finished is committed.
 */
export function OperationBanner() {
  const repo = useSelectionStore((s) => s.repoPath)!;
  const showDialog = useDialogStore((s) => s.show);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const op = useQuery({
    queryKey: repoKey(repo, "operation"),
    queryFn: () => operationStatus(repo),
  });

  const status = op.data;
  if (!status || !status.kind) return null;
  const blocked = status.conflicts > 0;
  const label = LABEL[status.kind];
  const step = status.current && status.total ? ` (commit ${status.current} of ${status.total})` : "";

  return (
    <div className="error-card" role="status" style={{ position: "static", marginBottom: 10 }}>
      <h4>{label} is in progress{step}</h4>
      <p className="muted" style={{ margin: "4px 0" }}>
        {blocked
          ? `${status.conflicts} file(s) still have conflicts. Resolve them before continuing.`
          : "All conflicts are resolved. Continue to finish, or abort to return to where you started."}
      </p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {blocked && <button onClick={() => showDialog("conflicts")}>Resolve conflicts…</button>}
        <button className="primary" disabled={blocked} onClick={() => void run(() => operationContinue(repo))}>
          Continue
        </button>
        {status.can_skip && (
          <button
            disabled={blocked}
            onClick={() =>
              confirm({
                title: "Skip this commit?",
                description: "The commit being replayed is dropped from the rebase. Its changes are not applied.",
                confirmLabel: "Skip commit",
                destructive: true,
                onConfirm: async () => { await run(() => operationSkip(repo)); },
              })
            }
          >
            Skip commit
          </button>
        )}
        <button
          className="danger"
          onClick={() =>
            confirm({
              title: `Abort ${label.toLowerCase()}?`,
              description: "Work done in this operation is discarded and the branch returns to where it was before it started.",
              confirmLabel: "Abort",
              destructive: true,
              onConfirm: async () => { await run(() => abortInProgress(repo)); },
            })
          }
        >
          Abort
        </button>
      </div>
    </div>
  );
}
