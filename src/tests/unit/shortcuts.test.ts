import { describe, expect, it } from "vitest";
import { findConflicts, matchesShortcut } from "../../utils/shortcuts";

const press = (init: KeyboardEventInit) => new KeyboardEvent("keydown", init);

describe("shortcuts", () => {
  it("matches a modifier combo case-insensitively", () => {
    expect(matchesShortcut(press({ key: "K", metaKey: true }), "mod+k")).toBe(true);
    expect(matchesShortcut(press({ key: "k", ctrlKey: true }), "mod+k")).toBe(true);
  });

  it("rejects a combo with a missing modifier", () => {
    expect(matchesShortcut(press({ key: "k" }), "mod+k")).toBe(false);
  });

  it("reports duplicate bindings", () => {
    const conflicts = findConflicts({ palette: "mod+k", search: "mod+k", other: "mod+j" });
    expect(conflicts.length).toBe(1);
    expect(conflicts[0]).toContain("palette");
  });
});
