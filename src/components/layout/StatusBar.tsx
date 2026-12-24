import { useMemo } from "react";
import { useSelectionStore } from "../../stores/selectionStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { useBranches, useStatus } from "../../hooks/useRepository";
import { useOperationStore } from "../../stores/operationStore";
import { cancelRunning } from "../../hooks/useOperation";

export function StatusBar() {
  const repo = useSelectionStore((state) => state.repoPath);
  const setMode = useLayoutStore((state) => state.setMode);
  const branches = useBranches(repo);
  const status = useStatus(repo);
  const operations = useOperationStore((state) => state.operations);
  const running = useMemo(() => Object.values(operations).filter((item) => item.status === "running").slice(-1)[0], [operations]);
  const completed = Object.values(operations).filter((item) => item.status !== "running").length;
  const current = branches.data?.find((branch) => branch.is_current);
  const changed = (status.data?.staged.length ?? 0) + (status.data?.unstaged.length ?? 0) + (status.data?.untracked.length ?? 0);
  return (
    <footer className="status-bar master-status-bar" aria-label="Application status">
      <div className="status-bar-left">
        <span className={repo ? "status-indicator online" : "status-indicator"} aria-hidden="true" />
        <span>{repo ? current?.name ?? status.data?.branch.head ?? "Detached HEAD" : "No repository open"}</span>
        {repo && <span className="status-separator" />}
        {repo && <span>{changed ? changed + " changed" : "Working tree clean"}</span>}
        {repo && current && <span className="status-divergence"><span>↑ {current.ahead}</span><span>↓ {current.behind}</span></span>}
      </div>
      <div className="status-bar-right">
        {running ? <>
          <span className="operation-live-dot" aria-hidden="true" />
          <span className="operation-live-label">{running.label}</span>
          <span className="operation-live-output">{running.lines.at(-1) ?? "Working…"}</span>
          <button type="button" className="status-cancel" onClick={() => void cancelRunning(running.id).catch(() => undefined)}>Cancel</button>
        </> : <span className="status-idle">{completed ? "Operations ready" : "Ready"}</span>}
        <button type="button" className="status-journal-link" onClick={() => setMode("activity")}>Activity ↗</button>
      </div>
    </footer>
  );
}
