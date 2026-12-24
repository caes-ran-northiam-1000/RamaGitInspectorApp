import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useCommand } from "../../hooks/useCommand";
import { useDestructiveAction } from "../../hooks/useDestructiveAction";
import { repoKey } from "../../hooks/useRepository";
import {
  conflictMarkResolved,
  conflictSides,
  conflictTakeSide,
  conflictSaveResolution,
  conflictsList,
} from "../../services/git-api/advanced";
import { Modal } from "../common/Modal";
import { EmptyState } from "../common/EmptyState";
import { t } from "../../i18n";

export function ConflictAssistant() {
  const repo = useSelectionStore((state) => state.repoPath);
  const close = useDialogStore((state) => state.close);
  const run = useCommand();
  const confirm = useDestructiveAction();
  const [chosen, setChosen] = useState<string | null>(null);
  const [content, setContent] = useState("");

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

  useEffect(() => {
    setContent(sides.data?.working ?? "");
  }, [sides.data?.path, sides.data?.working]);

  const hasMarkers = content.split("\n").some((line) =>
    line.startsWith("<<<<<<< ") || line.startsWith("=======") || line.startsWith(">>>>>>> "),
  );

  return (
    <Modal title={t("conflicts.title")} onClose={close} footer={<button onClick={close}>Close</button>}>
      {list.isLoading && <p className="muted">Reading conflicted files…</p>}
      {list.data?.length === 0 && <EmptyState>No conflicts. Nothing needs resolving.</EmptyState>}
      {list.data && list.data.length > 0 && (
        <div className="conflict-assistant">
          <label>
            File
            <select aria-label="Conflicted file" value={path ?? ""} onChange={(event) => setChosen(event.target.value)}>
              {list.data.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          {sides.data && <>
            {sides.data.is_binary
              ? <p className="management-callout">This is a binary conflict. Choose one whole side to resolve it.</p>
              : <>
                <div className="conflict-stage-grid">
                  <div><h4>Base</h4><pre>{sides.data.base ?? "(not present)"}</pre></div>
                  <div><h4>Ours</h4><pre>{sides.data.ours ?? "(deleted on our side)"}</pre></div>
                  <div><h4>Theirs</h4><pre>{sides.data.theirs ?? "(deleted on their side)"}</pre></div>
                </div>
                <label className="conflict-editor-label">Merged working result
                  <textarea spellCheck={false} rows={16} value={content} onChange={(event) => setContent(event.target.value)} />
                </label>
                {hasMarkers && <p className="badge warn">Conflict markers remain. Remove them before saving.</p>}
              </>}
            <div className="conflict-assistant-actions">
              <button disabled={sides.data.is_binary} onClick={() => void run(() => conflictTakeSide(repo!, path!, "base"))}>Take base</button>
              <button onClick={() => void run(() => conflictTakeSide(repo!, path!, "ours"))}>Take ours</button>
              <button onClick={() => void run(() => conflictTakeSide(repo!, path!, "theirs"))}>Take theirs</button>
              {!sides.data.is_binary && <button className="primary" disabled={hasMarkers || content.length > 8 * 1024 * 1024}
                onClick={() => void run(() => conflictSaveResolution(repo!, path!, content))}>Save resolution and stage</button>}
              <button onClick={() => {
                if (sides.data?.has_markers) {
                  confirm({
                    title: "Stage this file even though conflict markers remain?",
                    description: "This explicitly bypasses the marker check. The markers will be included in the resulting commit.",
                    confirmLabel: "Stage despite markers",
                    onConfirm: async () => { await run(() => conflictMarkResolved(repo!, path!, true)); },
                  });
                } else {
                  void run(() => conflictMarkResolved(repo!, path!, false));
                }
              }}>Mark resolved</button>
            </div>
          </>}
        </div>
      )}
    </Modal>
  );
}
