import { useMemo, useState } from "react";
import { Modal } from "../common/Modal";
import { matchesQuery, type PaletteCommand } from "./CommandRegistry";

export interface PaletteSearchItem {
  id: string;
  label: string;
  category: string;
  description?: string;
  run: () => void | Promise<void>;
}

interface CommandPaletteProps {
  commands: PaletteCommand[];
  searchItems?: PaletteSearchItem[];
  hasRepo: boolean;
  onClose: () => void;
}

export function CommandPalette({ commands, searchItems = [], hasRepo, onClose }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const visible = useMemo(() => [
    ...commands.filter((command) => (hasRepo || !command.needsRepo) && matchesQuery(command.label, query))
      .map((command) => ({ id: `command:${command.id}`, label: command.label, category: "Command", description: command.shortcut, run: command.run })),
    ...(query.trim().length >= 2
      ? searchItems.filter((item) => hasRepo && matchesQuery(`${item.category} ${item.label}`, query)).slice(0, 100)
      : []),
  ], [commands, hasRepo, query, searchItems]);

  const runAt = (position: number) => {
    const item = visible[position];
    if (!item) return;
    onClose();
    void item.run();
  };

  return (
    <Modal title="Command and repository search" onClose={onClose}>
      <input autoFocus aria-label="Search commands and repository" placeholder="Search commands, files, branches, commits…" value={query}
        onChange={(event) => { setQuery(event.target.value); setIndex(0); }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") { event.preventDefault(); setIndex((value) => Math.min(value + 1, visible.length - 1)); }
          if (event.key === "ArrowUp") { event.preventDefault(); setIndex((value) => Math.max(value - 1, 0)); }
          if (event.key === "Enter") { event.preventDefault(); runAt(index); }
        }} />
      <div className="palette-list" role="listbox" aria-label="Search results" style={{ marginTop: 8, maxHeight: "60vh", overflowY: "auto" }}>
        {visible.length === 0 && <p className="empty">No matching commands or repository items.</p>}
        {visible.map((item, position) => (
          <button key={item.id} role="option" aria-selected={position === index} onMouseEnter={() => setIndex(position)} onClick={() => runAt(position)}>
            <span className="palette-entry">
              <span className="palette-category">{item.category}</span>
              <span className="palette-entry-label">{item.label}</span>
              {item.description && <span className="palette-entry-description">{item.description}</span>}
            </span>
          </button>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 11, margin: "8px 0 0" }}>Search includes recent commits and up to 5,000 tracked or unignored file paths in the active repository.</p>
    </Modal>
  );
}
