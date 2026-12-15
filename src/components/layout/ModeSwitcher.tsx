import { useLayoutStore, type Mode } from "../../stores/layoutStore";

const MODES: { id: Mode; label: string; shortcut: string }[] = [
  { id: "working", label: "Working", shortcut: "⌘1" },
  { id: "history", label: "History", shortcut: "⌘2" },
];

export function ModeSwitcher() {
  const mode = useLayoutStore((s) => s.mode);
  const setMode = useLayoutStore((s) => s.setMode);
  return (
    <nav className="mode-switcher" aria-label="Workspace mode">
      {MODES.map((m) => (
        <button key={m.id} aria-pressed={mode === m.id} onClick={() => setMode(m.id)} title={m.shortcut}>
          {m.label}
        </button>
      ))}
    </nav>
  );
}
