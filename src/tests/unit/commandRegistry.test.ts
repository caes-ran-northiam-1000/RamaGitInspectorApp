import { describe, expect, it, vi } from "vitest";
import { buildCommands, type PaletteHandlers } from "../../components/command-palette/CommandRegistry";

describe("command palette inspection navigation", () => {
  it("exposes Inspect as a repository-scoped command", () => {
    const handler = vi.fn();
    const handlers: PaletteHandlers = {
      openRepository: vi.fn(),
      newRepository: vi.fn(),
      clone: vi.fn(),
      fetch: vi.fn(),
      pull: vi.fn(),
      push: vi.fn(),
      workingMode: vi.fn(),
      historyMode: vi.fn(),
      compareMode: vi.fn(),
      manageMode: vi.fn(),
      inspectMode: vi.fn(),
      reviewMode: vi.fn(),
      interactiveRebase: handler,
      toggleInspector: vi.fn(),
      toggleSidebar: vi.fn(),
      migrate: vi.fn(),
      recovery: vi.fn(),
      journal: vi.fn(),
      settings: vi.fn(),
      shortcuts: vi.fn(),
    };
    const command = buildCommands(handlers).find((item) => item.id === "inspect");
    expect(command).toMatchObject({
      label: "Open repository inspection",
      shortcut: "⌘5",
      needsRepo: true,
    });
    command?.run();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});


describe("interactive rebase navigation", () => {
  it("exposes the rebase planner as a repository-scoped command", () => {
    const handler = vi.fn();
    const handlers: PaletteHandlers = {
      openRepository: vi.fn(), newRepository: vi.fn(), clone: vi.fn(), fetch: vi.fn(), pull: vi.fn(), push: vi.fn(),
      workingMode: vi.fn(), historyMode: vi.fn(), compareMode: vi.fn(), manageMode: vi.fn(), inspectMode: vi.fn(), reviewMode: vi.fn(),
      interactiveRebase: handler, toggleInspector: vi.fn(), toggleSidebar: vi.fn(), migrate: vi.fn(), recovery: vi.fn(),
      journal: vi.fn(), settings: vi.fn(), shortcuts: vi.fn(),
    };
    const command = buildCommands(handlers).find((item) => item.id === "rebase");
    expect(command).toMatchObject({ label: "Plan interactive rebase", needsRepo: true });
    command?.run();
    expect(handler).toHaveBeenCalledTimes(1);
  });
});
