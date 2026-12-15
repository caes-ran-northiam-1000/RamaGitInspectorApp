import { useMemo, useState } from "react";
import { Modal } from "../common/Modal";
import { matchesQuery, type PaletteCommand } from "./CommandRegistry";

interface CommandPaletteProps {
  commands: PaletteCommand[];
  hasRepo: boolean;
  onClose: () => void;
}

/** Keyboard-first: type to filter, arrows to move, Enter to run. */
export function CommandPalette({ commands, hasRepo, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);

  const visible = useMemo(
    () => commands.filter((c) => (hasRepo || !c.needsRepo) && matchesQuery(c.label, query)),
    [commands, hasRepo, query],
  );

  const runAt = (i: number) => {
    const command = visible[i];
    if (!command) return;
    onClose();
    void command.run();
  };

  return (
    <Modal title="Command palette" onClose={onClose}>
      <input
        aria-label="Search commands"
        placeholder="Type a command…"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setIndex(0); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, visible.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
          if (e.key === "Enter") { e.preventDefault(); runAt(index); }
        }}
      />
      <div className="palette-list" role="listbox" aria-label="Commands" style={{ marginTop: 8 }}>
        {visible.length === 0 && <p className="empty">No matching commands.</p>}
        {visible.map((c, i) => (
          <button key={c.id} role="option" aria-selected={i === index} onMouseEnter={() => setIndex(i)} onClick={() => runAt(i)}>
            <span>{c.label}</span>
            {c.shortcut && <span className="muted mono">{c.shortcut}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}
