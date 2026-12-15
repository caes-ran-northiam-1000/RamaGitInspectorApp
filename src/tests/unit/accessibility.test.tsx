import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import axe from "axe-core";
import { describe, expect, it, vi } from "vitest";
import { Welcome } from "../../components/panels/Welcome";
import { ShortcutsDialog } from "../../components/dialogs/ShortcutsDialog";
import { PreferenceControls } from "../../components/layout/PreferenceControls";

vi.mock("../../services/git-api/repository", () => ({
  recentRepositories: () => Promise.resolve([]),
  setRecentPinned: () => Promise.resolve(),
  removeRecent: () => Promise.resolve(),
}));

function wrap(ui: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={client}>{ui}</QueryClientProvider>;
}

/** Colour contrast is checked against the real token values in preferences tests; jsdom has no layout to measure. */
async function violations(container: HTMLElement) {
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.help}`);
}

describe("accessibility", () => {
  it("welcome screen has no axe violations", async () => {
    const { container } = render(wrap(<Welcome />));
    expect(await violations(container)).toEqual([]);
  });

  it("shortcut sheet has no axe violations", async () => {
    const { container } = render(<ShortcutsDialog />);
    expect(await violations(container)).toEqual([]);
  });

  it("theme and density controls are labelled", async () => {
    const { container, getByLabelText } = render(<PreferenceControls />);
    expect(getByLabelText("Theme")).toBeTruthy();
    expect(getByLabelText("Density")).toBeTruthy();
    expect(await violations(container)).toEqual([]);
  });
});
