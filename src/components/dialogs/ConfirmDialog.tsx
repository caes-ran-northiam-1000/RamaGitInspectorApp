import { useState } from "react";
import { useDialogStore } from "../../stores/dialogStore";
import { Modal } from "../common/Modal";

/** The one confirmation dialog for destructive actions. Shows what changes and what can be recovered. */
export function ConfirmDialog() {
  const request = useDialogStore((s) => s.confirm);
  const close = useDialogStore((s) => s.close);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);

  if (!request) return null;
  const needsTyping = Boolean(request.typeToConfirm);
  const enabled = !busy && (!needsTyping || typed === request.typeToConfirm);

  return (
    <Modal
      title={request.title}
      onClose={() => { setTyped(""); close(); }}
      footer={
        <>
          <button onClick={() => { setTyped(""); close(); }}>Cancel</button>
          <button
            className={request.destructive ? "danger" : "primary"}
            disabled={!enabled}
            onClick={async () => {
              setBusy(true);
              try {
                await request.onConfirm();
              } finally {
                setBusy(false);
                setTyped("");
                close();
              }
            }}
          >
            {request.confirmLabel}
          </button>
        </>
      }
    >
      <p>{request.description}</p>
      {needsTyping && (
        <label className="form" style={{ display: "grid", gap: 4 }}>
          <span className="muted">Type <strong className="mono">{request.typeToConfirm}</strong> to confirm</span>
          <input aria-label="Confirmation text" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
        </label>
      )}
    </Modal>
  );
}
