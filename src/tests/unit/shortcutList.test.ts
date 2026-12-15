import { describe, expect, it } from "vitest";
import { SHORTCUTS, displayCombo } from "../../features/help/shortcutList";
import { findConflicts, parseShortcut } from "../../utils/shortcuts";

describe("shortcut list", () => {
  it("has no two commands on the same combo", () => {
    const map = Object.fromEntries(SHORTCUTS.map((s) => [s.label, s.combo]));
    expect(findConflicts(map)).toEqual([]);
  });

  it("every combo parses to a non-empty key", () => {
    for (const s of SHORTCUTS) expect(parseShortcut(s.combo).key.length).toBeGreaterThan(0);
  });

  it("shows the command key on macOS and Ctrl elsewhere", () => {
    expect(displayCombo("mod+k", true)).toBe("⌘K");
    expect(displayCombo("mod+k", false)).toBe("Ctrl+K");
  });
});
