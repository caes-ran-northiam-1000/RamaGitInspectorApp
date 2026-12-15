import { useQuery } from "@tanstack/react-query";
import { useSelectionStore } from "../../stores/selectionStore";
import { repoKey } from "../../hooks/useRepository";
import { effectiveConfig, openRepository } from "../../services/git-api/repository";
import { githubAccount } from "../../services/git-api/github";
import { lfsStatus, submodulesList } from "../../services/git-api/advanced";
import { useDialogStore } from "../../stores/dialogStore";
import { EmptyState } from "../common/EmptyState";

export function InspectorDrawer() {
  const repo = useSelectionStore((s) => s.repoPath);
  const show = useDialogStore((s) => s.show);
  const info = useQuery({ queryKey: repoKey(repo ?? "", "info"), queryFn: () => openRepository(repo!), enabled: Boolean(repo), staleTime: 30_000 });
  const config = useQuery({ queryKey: repoKey(repo ?? "", "config"), queryFn: () => effectiveConfig(repo!), enabled: Boolean(repo) });
  const account = useQuery({ queryKey: ["github", "account"], queryFn: githubAccount, retry: false, staleTime: 60_000 });
  const submodules = useQuery({ queryKey: repoKey(repo ?? "", "submodules"), queryFn: () => submodulesList(repo!), enabled: Boolean(repo) });
  const lfs = useQuery({ queryKey: repoKey(repo ?? "", "lfs"), queryFn: () => lfsStatus(repo!), enabled: Boolean(repo) });

  if (!repo) return <aside className="inspector" />;

  return (
    <aside className="inspector" aria-label="Repository inspector">
      <h3 className="section-title">Repository</h3>
      {info.data ? (
        <dl style={{ margin: 0, display: "grid", gap: 6 }}>
          <div><dt className="muted">Kind</dt><dd style={{ margin: 0 }}>{info.data.kind.replace("_", " ")}{info.data.read_only ? " (read-only)" : ""}</dd></div>
          <div><dt className="muted">Path</dt><dd className="mono" style={{ margin: 0, wordBreak: "break-all" }}>{info.data.path}</dd></div>
          <div><dt className="muted">Git directory</dt><dd className="mono" style={{ margin: 0, wordBreak: "break-all" }}>{info.data.git_dir}</dd></div>
        </dl>
      ) : (
        <EmptyState>Loading…</EmptyState>
      )}

      <h3 className="section-title">Configuration</h3>
      {config.data?.length === 0 && <EmptyState>No key settings found.</EmptyState>}
      <ul className="list">
        {config.data?.map((c) => (
          <li key={`${c.origin}-${c.key}`} title={c.origin}>
            <span className="grow mono">{c.key}={c.value}</span>
            <span className="badge">{c.scope}</span>
          </li>
        ))}
      </ul>

      <h3 className="section-title">Submodules</h3>
      {submodules.data?.length === 0 && <p className="muted" style={{ margin: "4px 0" }}>No submodules.</p>}
      <ul className="list">
        {submodules.data?.map((s) => (
          <li key={s.path} title={s.sha}>
            <span className="grow mono">{s.path}</span>
            <span className={`badge ${s.state === "clean" ? "ok" : "warn"}`}>{s.state}</span>
          </li>
        ))}
      </ul>

      <h3 className="section-title">Git LFS</h3>
      {lfs.data && !lfs.data.installed && (
        <p className="muted" style={{ margin: "4px 0" }}>
          Git LFS is not installed. Files routed through LFS will show as pointers until it is.
        </p>
      )}
      {lfs.data?.installed && (
        <p className="muted" style={{ margin: "4px 0" }}>
          {lfs.data.version ?? "Installed"}{lfs.data.tracked_files !== null ? ` · ${lfs.data.tracked_files} tracked files` : ""}
        </p>
      )}
      {lfs.data && lfs.data.patterns.length > 0 && (
        <ul className="list">
          {lfs.data.patterns.map((p) => (
            <li key={p}><span className="grow mono">{p}</span></li>
          ))}
        </ul>
      )}

      <h3 className="section-title">GitHub</h3>
      <p className="muted" style={{ margin: "4px 0" }}>
        {account.data ? <>Signed in as <strong>{account.data.login}</strong></> : "Not signed in. GitHub is optional."}
      </p>
      <button onClick={() => show("migration")} style={{ width: "100%" }}>Migrate or connect to GitHub…</button>

      <h3 className="section-title">Advanced</h3>
      <div style={{ display: "grid", gap: 6 }}>
        <button onClick={() => show("conflicts")}>Conflict assistant…</button>
        <button onClick={() => show("rebase")}>Interactive rebase…</button>
        <button onClick={() => show("force-push")}>Force push with lease…</button>
      </div>

      <h3 className="section-title">Tools</h3>
      <div style={{ display: "grid", gap: 6 }}>
        <button onClick={() => show("shortcuts")}>Keyboard shortcuts (⌘/)</button>
        <button onClick={() => show("recovery")}>Recovery…</button>
        <button onClick={() => show("journal")}>Operation journal…</button>
      </div>
    </aside>
  );
}
