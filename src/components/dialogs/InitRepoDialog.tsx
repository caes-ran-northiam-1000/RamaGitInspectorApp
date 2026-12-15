import { useState } from "react";
import { useDialogStore } from "../../stores/dialogStore";
import { initRepository } from "../../services/git-api/repository";
import { pickFolder, activateRepository } from "../../services/repoActions";
import { useCommand } from "../../hooks/useCommand";
import { Modal } from "../common/Modal";

export function InitRepoDialog() {
  const close = useDialogStore((s) => s.close);
  const run = useCommand();
  const [folder, setFolder] = useState<string | null>(null);
  const [branch, setBranch] = useState("main");

  return (
    <Modal
      title="New repository"
      onClose={close}
      footer={
        <>
          <button onClick={close}>Cancel</button>
          <button
            className="primary"
            disabled={!folder}
            onClick={async () => {
              const info = await run(() => initRepository(folder!, branch.trim() || undefined));
              if (info) {
                await activateRepository(info.path);
                close();
              }
            }}
          >
            Create
          </button>
        </>
      }
    >
      <p className="muted" style={{ margin: 0 }}>Creates an empty repository. No initial commit is added, so your first commit is yours.</p>
      <div className="form">
        <div className="row">
          <button type="button" onClick={async () => setFolder((await pickFolder("Choose a folder for the repository")) ?? folder)}>Choose folder…</button>
          <span className="muted mono">{folder ?? "No folder chosen"}</span>
        </div>
        <label>
          Default branch name
          <input aria-label="Default branch name" value={branch} onChange={(e) => setBranch(e.target.value)} />
        </label>
      </div>
    </Modal>
  );
}
