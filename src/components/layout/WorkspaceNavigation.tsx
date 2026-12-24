import { useLayoutStore, type Mode } from "../../stores/layoutStore";
import { useDialogStore } from "../../stores/dialogStore";
import { FileExplorer } from "../panels/FileExplorer";

const GROUPS: { title: string; items: { id: Mode; label: string; glyph: string; hint?: string }[] }[] = [
  { title: "Workspace", items: [
    { id: "overview", label: "Overview", glyph: "◫" },
    { id: "working", label: "Changes", glyph: "⌁", hint: "⌘1" },
    { id: "history", label: "History", glyph: "◷", hint: "⌘2" },
    { id: "compare", label: "Compare", glyph: "⇄", hint: "⌘3" },
  ]},
  { title: "Repository", items: [
    { id: "manage", label: "Git Management", glyph: "⑂", hint: "⌘4" },
    { id: "inspect", label: "Insights", glyph: "◈", hint: "⌘5" },
  ]},
  { title: "Collaboration", items: [
    { id: "github", label: "GitHub", glyph: "⌘", hint: "⌘7" },
  ]},
  { title: "Safety & activity", items: [
    { id: "recovery", label: "Recovery", glyph: "↶", hint: "⌘6" },
    { id: "activity", label: "Activity Journal", glyph: "≋" },
  ]},
];

export function WorkspaceNavigation({ mode, hasRepository }: { mode: Mode; hasRepository: boolean }) {
  const setMode = useLayoutStore((s) => s.setMode);
  const show = useDialogStore((s) => s.show);
  const activeMode = mode === "review" ? "working" : mode;

  return (
    <aside className="workspace-nav" aria-label="Primary workspace navigation">
      <div className="workspace-nav-brand">
        <div className="workspace-brand-mark">R</div>
        <div className="workspace-brand-copy">
          <strong>RAMA</strong>
          <span>GIT INSPECTOR</span>
        </div>
        <span className="workspace-brand-version">1000</span>
      </div>
      <div className="workspace-nav-scroll">
        {GROUPS.map((group) => (
          <section className="workspace-nav-group" key={group.title}>
            <h2>{group.title}</h2>
            <nav aria-label={group.title}>
              {group.items.map((item) => {
                const needsRepo = !["overview", "github", "activity"].includes(item.id);
                const selected = activeMode === item.id;
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`workspace-nav-item ${selected ? "active" : ""}`}
                    aria-current={selected ? "page" : undefined}
                    aria-label={item.label}
                    disabled={needsRepo && !hasRepository}
                    onClick={() => setMode(item.id)}
                    title={item.hint ? `${item.label} · ${item.hint}` : item.label}
                  >
                    <span className="workspace-nav-glyph" aria-hidden="true">{item.glyph}</span>
                    <span className="workspace-nav-label">{item.label}</span>
                    {item.hint && <kbd>{item.hint}</kbd>}
                  </button>
                );
              })}
            </nav>
          </section>
        ))}
        {hasRepository && activeMode === "working" && (
          <section className="workspace-nav-files">
            <div className="workspace-nav-files-heading">
              <h2>Repository files</h2>
              <span>Browse</span>
            </div>
            <FileExplorer />
          </section>
        )}
      </div>
      <div className="workspace-nav-footer">
        <button type="button" className="workspace-nav-item" onClick={() => show("shortcuts")}>
          <span className="workspace-nav-glyph" aria-hidden="true">⌨</span>
          <span className="workspace-nav-label">Keyboard shortcuts</span>
          <kbd>⌘/</kbd>
        </button>
        <button type="button" className="workspace-nav-item" onClick={() => show("settings")}>
          <span className="workspace-nav-glyph" aria-hidden="true">⚙</span>
          <span className="workspace-nav-label">Settings</span>
          <kbd>⌘,</kbd>
        </button>
      </div>
    </aside>
  );
}
