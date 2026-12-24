import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { useLayoutStore } from "../../stores/layoutStore";
import { usePanelResize } from "../../hooks/usePanelResize";
import { repoKey } from "../../hooks/useRepository";
import { effectiveConfig, openRepository } from "../../services/git-api/repository";
import { githubCheckAuth } from "../../services/git-api/github";
import { lfsStatus, submodulesList } from "../../services/git-api/advanced";
import { useDialogStore } from "../../stores/dialogStore";
import { EmptyState } from "../common/EmptyState";

export function InspectorDrawer() {
  const repo = useSelectionStore((s) => s.repoPath);
  const inspectorOpen = useLayoutStore((s) => s.inspectorOpen);
  const inspectorWidth = useLayoutStore((s) => s.inspectorWidth);
  const show = useDialogStore((s) => s.show);
  const { handleMouseDown } = usePanelResize("inspector");
  const info = useQuery({ queryKey: repoKey(repo ?? "", "info"), queryFn: () => openRepository(repo!), enabled: Boolean(repo), staleTime: 30_000 });
  const config = useQuery({ queryKey: repoKey(repo ?? "", "config"), queryFn: () => effectiveConfig(repo!), enabled: Boolean(repo) });
  const account = useQuery({ queryKey: ["github", "oauth", "account"], queryFn: githubCheckAuth, retry: false, staleTime: 60_000 });
  const submodules = useQuery({ queryKey: repoKey(repo ?? "", "submodules"), queryFn: () => submodulesList(repo!), enabled: Boolean(repo) });
  const lfs = useQuery({ queryKey: repoKey(repo ?? "", "lfs"), queryFn: () => lfsStatus(repo!), enabled: Boolean(repo) });

  if (!repo) return <aside className={`inspector ${inspectorOpen ? "open" : ""}`} style={{ width: inspectorWidth }} />;

  return (
    <aside 
      className={`inspector ${inspectorOpen ? "open" : ""}`} 
      aria-label="Repository inspector"
      style={{ width: inspectorWidth }}
    >
      <div className="inspector-header">
        <h2 className="section-title">Inspector</h2>
        <button className="icon-button" onClick={() => useLayoutStore.getState().toggleInspector()} aria-label="Close inspector">✕</button>
      </div>
      <div className="inspector-resize-handle" onMouseDown={handleMouseDown} aria-label="Resize inspector" />
      <div className="inspector-content">
        <div className="inspector-section">
          <h3 className="inspector-section-title">Repository</h3>
          {info.data ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
              <div className="inspector-item">
                <span className="inspector-item-label">Kind</span>
                <span className="inspector-item-value">{info.data.kind.replace("_", " ")}{info.data.read_only ? " (read-only)" : ""}</span>
              </div>
              <div className="inspector-item mono">
                <span className="inspector-item-label">Path</span>
                <span className="inspector-item-value" style={{ wordBreak: "break-all" }}>{info.data.path}</span>
              </div>
              <div className="inspector-item mono">
                <span className="inspector-item-label">Git directory</span>
                <span className="inspector-item-value" style={{ wordBreak: "break-all" }}>{info.data.git_dir}</span>
              </div>
            </div>
          ) : (
            <EmptyState>Loading…</EmptyState>
          )}
        </div>

        <div className="inspector-section">
          <h3 className="inspector-section-title">Configuration</h3>
          {config.data?.length === 0 && <EmptyState>No key settings found.</EmptyState>}
          <ul className="list" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            {config.data?.map((c) => (
              <li key={`${c.origin}-${c.key}`} title={c.origin} className="inspector-item mono">
                <span className="inspector-item-label" style={{ fontFamily: "var(--font-mono)" }}>{c.key}={c.value}</span>
                <span className="badge" style={{ fontSize: "11px", padding: "2px 6px" }}>{c.scope}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="inspector-section">
          <h3 className="inspector-section-title">Submodules</h3>
          {submodules.data?.length === 0 && <p className="muted" style={{ margin: "4px 0", fontSize: "13px" }}>No submodules.</p>}
          <ul className="list" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
            {submodules.data?.map((s) => (
              <li key={s.path} title={s.sha} className="inspector-item mono">
                <span className="inspector-item-label" style={{ fontFamily: "var(--font-mono)" }}>{s.path}</span>
                <span className={`badge ${s.state === "clean" ? "ok" : "warn"}`} style={{ fontSize: "11px", padding: "2px 6px" }}>{s.state}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="inspector-section">
          <h3 className="inspector-section-title">Git LFS</h3>
          {lfs.data && !lfs.data.installed && (
            <p className="muted" style={{ margin: "4px 0", fontSize: "13px" }}>
              Git LFS is not installed. Files routed through LFS will show as pointers until it is.
            </p>
          )}
          {lfs.data?.installed && (
            <p className="muted" style={{ margin: "4px 0", fontSize: "13px" }}>
              {lfs.data.version ?? "Installed"}{lfs.data.tracked_files !== null ? ` · ${lfs.data.tracked_files} tracked files` : ""}
            </p>
          )}
          {lfs.data && lfs.data.patterns.length > 0 && (
            <ul className="list" style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
              {lfs.data.patterns.map((p) => (
                <li key={p} className="inspector-item mono">
                  <span className="inspector-item-label" style={{ fontFamily: "var(--font-mono)" }}>{p}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="inspector-section">
          <h3 className="inspector-section-title">GitHub</h3>
          <div className="inspector-item">
            <span className="inspector-item-label">Status</span>
            <span className="inspector-item-value">
              {account.data ? <>Signed in as <strong>{account.data.login}</strong></> : "Not signed in"}
            </span>
          </div>
          <button 
            onClick={() => show("migration")} 
            style={{ 
              width: "100%", 
              padding: "10px 12px", 
              borderRadius: "6px", 
              border: "1px solid var(--border)", 
              background: "var(--bg)", 
              color: "var(--text)", 
              cursor: "pointer",
              fontSize: "13px",
              marginTop: "8px"
            }}
          >
            Migrate or connect to GitHub…
          </button>
        </div>

        <div className="inspector-section">
          <h3 className="inspector-section-title">Advanced</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <button 
              onClick={() => show("conflicts")}
              style={{ 
                padding: "10px 12px", 
                borderRadius: "6px", 
                border: "1px solid var(--border)", 
                background: "var(--bg)", 
                color: "var(--text)", 
                cursor: "pointer",
                fontSize: "13px",
                textAlign: "left"
              }}
            >
              Conflict assistant…
            </button>
            <button 
              onClick={() => show("rebase")}
              style={{ 
                padding: "10px 12px", 
                borderRadius: "6px", 
                border: "1px solid var(--border)", 
                background: "var(--bg)", 
                color: "var(--text)", 
                cursor: "pointer",
                fontSize: "13px",
                textAlign: "left"
              }}
            >
              Interactive rebase…
            </button>
            <button 
              onClick={() => show("force-push")}
              style={{ 
                padding: "10px 12px", 
                borderRadius: "6px", 
                border: "1px solid var(--border)", 
                background: "var(--bg)", 
                color: "var(--text)", 
                cursor: "pointer",
                fontSize: "13px",
                textAlign: "left"
              }}
            >
              Force push with lease…
            </button>
          </div>
        </div>

        <div className="inspector-section">
          <h3 className="inspector-section-title">Tools</h3>
          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            <button 
              onClick={() => show("shortcuts")}
              style={{ 
                padding: "10px 12px", 
                borderRadius: "6px", 
                border: "1px solid var(--border)", 
                background: "var(--bg)", 
                color: "var(--text)", 
                cursor: "pointer",
                fontSize: "13px",
                textAlign: "left"
              }}
            >
              Keyboard shortcuts (⌘/)
            </button>
            <button 
              onClick={() => show("recovery")}
              style={{ 
                padding: "10px 12px", 
                borderRadius: "6px", 
                border: "1px solid var(--border)", 
                background: "var(--bg)", 
                color: "var(--text)", 
                cursor: "pointer",
                fontSize: "13px",
                textAlign: "left"
              }}
            >
              Recovery…
            </button>
            <button 
              onClick={() => show("journal")}
              style={{ 
                padding: "10px 12px", 
                borderRadius: "6px", 
                border: "1px solid var(--border)", 
                background: "var(--bg)", 
                color: "var(--text)", 
                cursor: "pointer",
                fontSize: "13px",
                textAlign: "left"
              }}
            >
              Operation journal…
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}
