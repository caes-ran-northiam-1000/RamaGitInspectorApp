export interface PaletteCommand {
  id: string;
  label: string;
  shortcut?: string;
  /** Commands that need an open repository are hidden when none is open. */
  needsRepo: boolean;
  run: () => void | Promise<void>;
}

export type PaletteHandlers = Record<
  | "openRepository"
  | "newRepository"
  | "clone"
  | "fetch"
  | "pull"
  | "push"
  | "workingMode"
  | "historyMode"
  | "compareMode"
  | "manageMode"
  | "inspectMode"
  | "reviewMode"
  | "interactiveRebase"
  | "toggleInspector"
  | "toggleSidebar"
  | "migrate"
  | "recovery"
  | "journal"
  | "settings"
  | "shortcuts",
  () => void | Promise<void>
>;

/** Builds the palette list. Handlers are injected so the list can be tested without the UI. */
export function buildCommands(h: PaletteHandlers): PaletteCommand[] {
  return [
    { id: "open", label: "Open repository…", shortcut: "⌘O", needsRepo: false, run: h.openRepository },
    { id: "new", label: "New repository…", needsRepo: false, run: h.newRepository },
    { id: "clone", label: "Clone repository…", needsRepo: false, run: h.clone },
    { id: "fetch", label: "Fetch all remotes", needsRepo: true, run: h.fetch },
    { id: "pull", label: "Pull (fast-forward only)", needsRepo: true, run: h.pull },
    { id: "push", label: "Push current branch", needsRepo: true, run: h.push },
    { id: "working", label: "Show Working view", shortcut: "⌘1", needsRepo: true, run: h.workingMode },
    { id: "history", label: "Show History view", shortcut: "⌘2", needsRepo: true, run: h.historyMode },
    { id: "compare", label: "Show Compare view", shortcut: "⌘3", needsRepo: true, run: h.compareMode },
    { id: "manage", label: "Open Git management center", shortcut: "⌘4", needsRepo: true, run: h.manageMode },
    { id: "inspect", label: "Open repository inspection", shortcut: "⌘5", needsRepo: true, run: h.inspectMode },
    { id: "review", label: "Show Review view", shortcut: "⌘6", needsRepo: true, run: h.reviewMode },
    { id: "rebase", label: "Plan interactive rebase", needsRepo: true, run: h.interactiveRebase },
    { id: "inspector", label: "Toggle inspector", shortcut: "⌘I", needsRepo: false, run: h.toggleInspector },
    { id: "sidebar", label: "Toggle sidebar", shortcut: "⌘B", needsRepo: false, run: h.toggleSidebar },
    { id: "migrate", label: "Migrate or connect to GitHub…", needsRepo: true, run: h.migrate },
    { id: "recovery", label: "Open Recovery", needsRepo: false, run: h.recovery },
    { id: "journal", label: "Open operation journal", needsRepo: false, run: h.journal },
    { id: "settings", label: "Appearance settings", shortcut: "⌘,", needsRepo: false, run: h.settings },
    { id: "shortcuts", label: "Keyboard shortcuts", shortcut: "⌘/", needsRepo: false, run: h.shortcuts },
  ];
}

/** Case-insensitive subsequence match, so "chk" finds "Check out…". */
export function matchesQuery(label: string, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  let i = 0;
  const text = label.toLowerCase();
  for (const ch of q) {
    i = text.indexOf(ch, i);
    if (i === -1) return false;
    i += 1;
  }
  return true;
}
