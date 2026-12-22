/** Every keyboard shortcut the app handles. The cheat sheet is generated from this list. */
export interface ShortcutInfo {
  combo: string;
  label: string;
  area: "General" | "Navigation" | "Help";
}

export const SHORTCUTS: ShortcutInfo[] = [
  { combo: "mod+o", label: "Open repository", area: "General" },
  { combo: "mod+k", label: "Command palette", area: "General" },
  { combo: "mod+/", label: "Keyboard shortcuts", area: "Help" },
  { combo: "mod+1", label: "Working mode", area: "Navigation" },
  { combo: "mod+2", label: "History mode", area: "Navigation" },
  { combo: "mod+3", label: "Compare mode", area: "Navigation" },
  { combo: "mod+4", label: "Git management center", area: "Navigation" },
  { combo: "mod+5", label: "Repository inspection", area: "Navigation" },
  { combo: "mod+b", label: "Toggle sidebar", area: "Navigation" },
  { combo: "mod+i", label: "Toggle inspector", area: "Navigation" },
];

/** Shows a combo in the form the platform expects, for example "⌘K" on macOS. */
export function displayCombo(combo: string, isMac: boolean): string {
  return combo
    .split("+")
    .map((part) => {
      if (part === "mod") return isMac ? "⌘" : "Ctrl";
      if (part.length === 1) return part.toUpperCase();
      return part;
    })
    .join(isMac ? "" : "+");
}
