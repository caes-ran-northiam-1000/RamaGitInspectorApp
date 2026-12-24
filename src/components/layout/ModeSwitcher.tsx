import { useLayoutStore, type Mode } from "../../stores/layoutStore";

const MODES: { id: Mode; label: string; shortcut: string }[] = [
  { id: "working", label: "Working", shortcut: "⌘1" },
  { id: "history", label: "History", shortcut: "⌘2" },
  { id: "compare", label: "Compare", shortcut: "⌘3" },
  { id: "manage", label: "Manage", shortcut: "⌘4" },
  { id: "inspect", label: "Inspect", shortcut: "⌘5" },
  { id: "review", label: "Review", shortcut: "⌘6" },
  { id: "github", label: "GitHub", shortcut: "⌘7" },
];

export function ModeSwitcher() {
  const mode = useLayoutStore((state) => state.mode);
  const setMode = useLayoutStore((state) => state.setMode);
  return (
    <nav className="mode-switcher" aria-label="Workspace mode">
      {MODES.map((item) => (
        <button key={item.id} aria-pressed={mode === item.id} onClick={() => setMode(item.id)} title={item.shortcut}>
          {item.label}
        </button>
      ))}
    </nav>
  );
}
