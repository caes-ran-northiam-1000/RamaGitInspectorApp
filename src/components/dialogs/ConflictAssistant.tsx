import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { repoKey } from "../../hooks/useRepository";
import { conflictMarkResolved, conflictSides, conflictTakeSide, conflictsList } from "../../services/git-api/advanced";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";
import { t } from "../../i18n";

/**
 * Lists conflicted files and shows the ours and theirs versions side by side.
 * Resolution is explicit: take one side, or mark the edited file resolved.
 */
export function ConflictAssistant() {
  const repo = useSelectionStore((s) => s.repoPath);
  const close = useDialogStore((s) => s.close);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [chosen, setChosen] = useState<string | null>(null);

  const list = useQuery({
    queryKey: repoKey(repo ?? "", "conflicts"),
    queryFn: () => conflictsList(repo!),
    enabled: Boolean(repo),
  });
  const path = chosen && list.data?.includes(chosen) ? chosen : (list.data?.[0] ?? null);
  const sides = useQuery({
    queryKey: repoKey(repo ?? "", "conflict-sides", path ?? ""),
    queryFn: () => conflictSides(repo!, path!),
    enabled: Boolean(repo && path),
  });

  const footer = (
    <button onClick={close}>Close</button>
  );

  return (
    <Modal title={t("conflicts.title")} onClose={close} footer={footer}>
      {list.data?.length === 0 && <EmptyState>No conflicts. Nothing needs resolving.</EmptyState>}
      {list.data && list.data.length > 0 && (
        <div style={{ display: "grid", gap: 12 }}>
          <label>
            File
            <select aria-label="Conflicted file" value={path ?? ""} onChange={(e) => setChosen(e.target.value)}>
              {list.data.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
          </label>

          {sides.data && (
            <>
              {sides.data.is_binary && (
                <p className="empty">This file is binary. Take one whole side; the text view is not shown.</p>
              )}
              {sides.data.has_markers && (
                <p className="muted" style={{ margin: 0 }}>The working copy still has conflict markers.</p>
              )}
              {!sides.data.is_binary && (
                <div className="two-pane" style={{ gridTemplateColumns: "1fr 1fr" }}>
                  <div className="pane" aria-label="Ours">
                    <h4 className="section-title">Ours (current branch)</h4>
                    <pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 260, overflow: "auto" }}>
                      {sides.data.ours ?? "(deleted on this side)"}
                    </pre>
                  </div>
                  <div className="pane" aria-label="Theirs">
                    <h4 className="section-title">Theirs (incoming)</h4>
                    <pre className="mono" style={{ whiteSpace: "pre-wrap", maxHeight: 260, overflow: "auto" }}>
                      {sides.data.theirs ?? "(deleted on this side)"}
                    </pre>
                  </div>
                </div>
              )}
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button onClick={() => void run(() => conflictTakeSide(repo!, path!, "ours"))}>Take ours</button>
                <button onClick={() => void run(() => conflictTakeSide(repo!, path!, "theirs"))}>Take theirs</button>
                <button
                  className="primary"
                  onClick={() => {
                    if (sides.data?.has_markers) {
                      confirm({
                        title: "Mark as resolved with markers?",
                        description: "The file still contains conflict markers. Staging it now keeps them in your commit.",
                        confirmLabel: "Mark resolved anyway",
                        destructive: true,
                        onConfirm: async () => { await run(() => conflictMarkResolved(repo!, path!, true)); },
                      });
                    } else {
                      void run(() => conflictMarkResolved(repo!, path!, false));
                    }
                  }}
                >
                  Mark resolved
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </Modal>
  );
}
