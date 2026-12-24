import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { WorkspaceNavigation } from "../../components/layout/WorkspaceNavigation";
import { useLayoutStore } from "../../stores/layoutStore";

describe("master workspace navigation", () => {
  beforeEach(() => { useLayoutStore.setState({ mode: "overview" }); });
  it("routes to primary repository workspaces", () => {
    const view = render(<WorkspaceNavigation mode="overview" hasRepository />);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(useLayoutStore.getState().mode).toBe("compare");
    view.rerender(<WorkspaceNavigation mode={useLayoutStore.getState().mode} hasRepository />);
    expect(screen.getByRole("button", { name: "Compare" })).toHaveAttribute("aria-current", "page");
    fireEvent.click(screen.getByRole("button", { name: "Git Management" }));
    expect(useLayoutStore.getState().mode).toBe("manage");
    fireEvent.click(screen.getByRole("button", { name: "Insights" }));
    expect(useLayoutStore.getState().mode).toBe("inspect");
    fireEvent.click(screen.getByRole("button", { name: "Recovery" }));
    expect(useLayoutStore.getState().mode).toBe("recovery");
  });
  it("disables repository destinations before a repository is open", () => {
    render(<WorkspaceNavigation mode="overview" hasRepository={false} />);
    expect(screen.getByRole("button", { name: "Changes" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Git Management" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "GitHub" })).toBeEnabled();
  });
});
