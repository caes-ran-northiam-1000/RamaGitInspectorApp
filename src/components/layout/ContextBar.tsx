import { useQuery } from "@tanstack/react-query";
import { useState, useRef, useEffect } from "react";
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
  const tabs = useSelectionStore((s) => s.tabs);
  const setRepo = useSelectionStore((s) => s.setRepo);
  const closeRepo = useSelectionStore((s) => s.closeRepo);
  const show = useDialogStore((s) => s.show);
  const setSyncMode = useDialogStore((s) => s.setSyncMode);
  const setSyncPanelOpen = useLayoutStore((s) => s.setSyncPanelOpen);
  const toggleInspector = useLayoutStore((s) => s.toggleInspector);
  const toggleSidebar = useLayoutStore((s) => s.toggleSidebar);
  const status = useStatus(repo);
  const remotes = useRemotes(repo);
  const operation = useOperation();
  const command = useCommand();

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const info = useQuery({
    queryKey: repoKey(repo ?? "", "info"),
    queryFn: () => openRepository(repo!),
    enabled: Boolean(repo),
    staleTime: 30_000,
  });

  const branch = status.data?.branch;
  const remoteName = remotes.data?.[0]?.name ?? "origin";
  const hasUpstream = Boolean(branch?.upstream);

  // Close dropdown when clicking outside
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [dropdownOpen]);

  async function openFolder() {
    const path = await pickFolder("Open a Git repository");
    if (path) {
      await command(() => activateRepository(path));
      setDropdownOpen(false);
    }
  }

  function handleSwitchRepo(path: string) {
    setRepo(path);
    setDropdownOpen(false);
  }

  function handleCloseRepo(path: string, event: React.MouseEvent) {
    event.stopPropagation();
    closeRepo(path);
  }

  return (
    <header className="context-bar">
      <button className="context-bar-toggle" onClick={toggleSidebar} aria-label="Toggle sidebar">
        <svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path d="M3 5H17" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          <path d="M3 10H17" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
          <path d="M3 15H17" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
        </svg>
      </button>

      <div className="repo-dropdown" ref={dropdownRef}>
        <button
          className="repo-dropdown-trigger"
          onClick={() => setDropdownOpen(!dropdownOpen)}
          aria-expanded={dropdownOpen}
          aria-haspopup="true"
        >
          <span className="repo-dropdown-label">
            {repo ? baseName(repo) : "No repository"}
          </span>
          <svg
            className={`repo-dropdown-chevron ${dropdownOpen ? "open" : ""}`}
            width="14" height="14" viewBox="0 0 14 14" fill="none"
          >
            <path d="M3 5L7 9L11 5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </button>

        {dropdownOpen && (
          <div className="repo-dropdown-menu">
            <button className="repo-dropdown-item" onClick={openFolder}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                <path d="M3 4H13M3 8H13M3 12H9" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
              </svg>
              Open Repository
            </button>
            <div className="repo-dropdown-divider" />
            {tabs.length === 0 && (
              <div className="repo-dropdown-empty">No open repositories</div>
            )}
            {tabs.map((tab) => (
              <div
                key={tab.path}
                className={`repo-dropdown-item repo-dropdown-item-repo ${tab.path === repo ? "active" : ""}`}
                onClick={() => handleSwitchRepo(tab.path)}
              >
                <span className="repo-dropdown-item-name">{tab.name}</span>
                <button
                  className="repo-dropdown-item-close"
                  onClick={(e) => handleCloseRepo(tab.path, e)}
                  aria-label={`Close ${tab.name}`}
                >
                  <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
                    <path d="M2 2L10 10M10 2L2 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
                  </svg>
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {repo && (
        <>
          <span className="badge" title="Current branch">
            {info.data?.detached ? "detached HEAD" : branch?.head ?? (info.data?.unborn ? "no commits yet" : "")}
          </span>
          {hasUpstream && (
            <span className="muted" title="Ahead and behind upstream">
              Ahead {branch?.ahead ?? 0}, Behind {branch?.behind ?? 0}
            </span>
          )}
          {status.data && !status.data.clean && <span className="badge warn">uncommitted changes</span>}
          {status.data?.in_progress && Object.values(status.data.in_progress).some(Boolean) && (
            <span className="badge warn">operation in progress</span>
          )}
          <span style={{ flex: 1 }} />
          <button
            disabled={!remotes.data?.length}
            onClick={() => {
              setSyncMode("fetch");
              setSyncPanelOpen(true);
            }}
          >
            Fetch
          </button>
          <button
            disabled={!remotes.data?.length || !branch?.head}
            onClick={() => {
              setSyncMode("pull");
              setSyncPanelOpen(true);
            }}
          >
            Pull
          </button>
          <button
            disabled={!remotes.data?.length || !branch?.head}
            onClick={() => {
              setSyncMode("push");
              setSyncPanelOpen(true);
            }}
          >
            Push
          </button>
          <button onClick={() => show("palette")} title="Command palette (Cmd/Ctrl+K)">Commands</button>
          <button onClick={() => show("settings")} aria-label="Settings">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
              <path d="M12 6V12L16 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
          </button>
          <button onClick={toggleInspector} aria-label="Toggle inspector">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
              <path d="M12 7V12L15 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
          </button>
        </>
      )}
      {!repo && (
        <>
          <span style={{ flex: 1 }} />
          <button onClick={() => show("settings")} aria-label="Settings">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
              <path d="M12 6V12L16 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
          </button>
          <button onClick={toggleInspector} aria-label="Toggle inspector">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2"/>
              <path d="M12 6V12L16 16" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
            </svg>
          </button>
        </>
      )}
    </header>
  );
}
