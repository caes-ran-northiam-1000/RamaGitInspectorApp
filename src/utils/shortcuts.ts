/**
 * Shortcut strings use "mod" for Command on macOS (Control elsewhere), for
 * example "mod+k" or "mod+shift+f". Matching is case-insensitive on the key.
 */
export interface ParsedShortcut {
  key: string;
  mod: boolean;
  shift: boolean;
  alt: boolean;
}

export function parseShortcut(combo: string): ParsedShortcut {
  const parts = combo.toLowerCase().split("+").map((p) => p.trim());
  const key = parts[parts.length - 1] ?? "";
  return {
    key,
    mod: parts.includes("mod"),
    shift: parts.includes("shift"),
    alt: parts.includes("alt"),
  };
}

export function matchesShortcut(event: KeyboardEvent, combo: string): boolean {
  const parsed = parseShortcut(combo);
  const modPressed = event.metaKey || event.ctrlKey;
  if (parsed.mod !== modPressed) return false;
  if (parsed.shift !== event.shiftKey) return false;
  if (parsed.alt !== event.altKey) return false;
  return event.key.toLowerCase() === parsed.key;
}

/** Returns the conflicting combo names if two commands share a shortcut. */
export function findConflicts(combos: Record<string, string>): string[] {
  const seen = new Map<string, string>();
  const conflicts: string[] = [];
  for (const [id, combo] of Object.entries(combos)) {
    const normalized = JSON.stringify(parseShortcut(combo));
    const other = seen.get(normalized);
    if (other) conflicts.push(`${other} and ${id} both use ${combo}`);
    else seen.set(normalized, id);
  }
  return conflicts;
}
