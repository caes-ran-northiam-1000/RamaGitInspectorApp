import { useState } from "react";
import { useDialogStore } from "../../stores/dialogStore";
import { useOperation } from "../../hooks/useOperation";
import { cloneRepository } from "../../services/git-api/sync";
import { pickFolder, activateRepository } from "../../services/repoActions";
import { Modal } from "../common/Modal";

/** Derives a folder name from a clone URL, for example "app" from ".../acme/app.git". */
export function nameFromUrl(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, "").replace(/\.git$/i, "");
  const last = cleaned.split(/[/:]/).pop() ?? "";
  return last.replace(/[^A-Za-z0-9._-]/g, "-");
}

export function CloneDialog() {
  const close = useDialogStore((s) => s.close);
  const operation = useOperation();
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [parent, setParent] = useState<string | null>(null);
  const [shallow, setShallow] = useState(false);

  const canClone = url.trim().length > 0 && parent !== null && name.trim().length > 0;

  return (
    <Modal
      title="Clone a repository"
      onClose={close}
      footer={
        <>
          <button onClick={close}>Cancel</button>
          <button
            className="primary"
            disabled={!canClone}
            onClick={async () => {
              let destination: string | null = null;
              const ok = await operation("Clone", async (opId) => {
                destination = await cloneRepository(url.trim(), parent!, name.trim(), shallow ? 1 : null, opId);
              });
              if (ok && destination) {
                await activateRepository(destination);
                close();
              }
            }}
          >
            Clone
          </button>
        </>
      }
    >
      <form className="form" onSubmit={(e) => e.preventDefault()}>
        <label>
          Repository URL
          <input
            aria-label="Repository URL"
            value={url}
            placeholder="https://github.com/owner/repo.git"
            onChange={(e) => {
              setUrl(e.target.value);
              if (!name) setName(nameFromUrl(e.target.value));
            }}
          />
        </label>
        <label>
          Folder name
          <input aria-label="Folder name" value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="row">
          <button type="button" onClick={async () => {
            const picked = await pickFolder("Choose where to clone");
            if (picked) setParent(picked);
          }}>Choose destination…</button>
          <span className="muted mono">{parent ?? "No folder chosen"}</span>
        </div>
        <label style={{ display: "flex", gap: 6, alignItems: "center" }}>
          <input type="checkbox" checked={shallow} onChange={(e) => setShallow(e.target.checked)} />
          Shallow clone (history depth 1). Faster, but history tools show less.
        </label>
      </form>
    </Modal>
  );
}
