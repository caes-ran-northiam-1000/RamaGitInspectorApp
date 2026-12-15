import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useDialogStore } from "../../stores/dialogStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { useStatus, useRemotes, repoKey } from "../../hooks/useRepository";
import { useOperation } from "../../hooks/useOperation";
import { useCommand } from "../../hooks/useCommand";
import { fetchRemote, pullBranch, pushBranch } from "../../services/git-api/sync";
import { openRepository } from "../../services/git-api/repository";
import { pickFolder, activateRepository } from "../../services/repoActions";
import { baseName } from "../../utils/format";

export function ContextBar() {
  const repo = useSelectionStore((s) => s.repoPath);
  const show = useDialogStore((s) => s.show);
  const toggleInspector = useLayoutStore((s) => s.toggleInspector);
  const toggleSidebar = useLayoutStore((s) => s.toggleSidebar);
  const status = useStatus(repo);
  const remotes = useRemotes(repo);
  const operation = useOperation();
  const command = useCommand();

  const info = useQuery({
    queryKey: repoKey(repo ?? "", "info"),
    queryFn: () => openRepository(repo!),
    enabled: Boolean(repo),
    staleTime: 30_000,
  });

  const branch = status.data?.branch;
  const remoteName = remotes.data?.[0]?.name ?? "origin";
  const hasUpstream = Boolean(branch?.upstream);

  async function openFolder() {
    const path = await pickFolder("Open a Git repository");
    if (path) await command(() => activateRepository(path));
  }

  return (
    <header className="context-bar">
      <button onClick={toggleSidebar} aria-label="Toggle sidebar">☰</button>
      <button className="primary" onClick={openFolder}>Open</button>
      {repo && (
        <>
          <span className="repo-name" title={repo}>{baseName(repo)}</span>
          <span className="badge" title="Current branch">
            {info.data?.detached ? "detached HEAD" : branch?.head ?? (info.data?.unborn ? "no commits yet" : "")}
          </span>
          {hasUpstream && (
            <span className="muted" title="Ahead and behind upstream">
              ↑{branch?.ahead ?? 0} ↓{branch?.behind ?? 0}
            </span>
          )}
          {status.data && !status.data.clean && <span className="badge warn">uncommitted changes</span>}
          {status.data?.in_progress && Object.values(status.data.in_progress).some(Boolean) && (
            <span className="badge warn">operation in progress</span>
          )}
          <span style={{ flex: 1 }} />
          <button
            disabled={!remotes.data?.length}
            onClick={() =>
              void operation(`Fetch ${remoteName}`, (opId) => fetchRemote(repo, remoteName, true, opId))
            }
          >
            Fetch
          </button>
          <button
            disabled={!remotes.data?.length || !branch?.head}
            onClick={() =>
              void operation("Pull (fast-forward only)", (opId) => pullBranch(repo, "fast_forward_only", opId))
            }
          >
            Pull
          </button>
          <button
            disabled={!remotes.data?.length || !branch?.head}
            onClick={() =>
              void operation(`Push to ${remoteName}`, (opId) =>
                pushBranch(repo, remoteName, null, !hasUpstream, opId),
              )
            }
          >
            Push
          </button>
          <button onClick={() => show("palette")} title="Command palette (Cmd/Ctrl+K)">Commands</button>
          <button onClick={() => show("settings")} aria-label="Settings">⚙</button>
          <button onClick={toggleInspector} aria-label="Toggle inspector">ⓘ</button>
        </>
      )}
      {!repo && (
        <>
          <span style={{ flex: 1 }} />
          <button onClick={() => show("settings")} aria-label="Settings">⚙</button>
          <button onClick={toggleInspector} aria-label="Toggle inspector">ⓘ</button>
        </>
      )}
    </header>
  );
}
