import { render } from "@testing-library/react";
import { fireEvent, screen } from "@testing-library/dom";
import { beforeEach, describe, expect, it } from "vitest";
import { ModeSwitcher } from "../../components/layout/ModeSwitcher";
import { useLayoutStore } from "../../stores/layoutStore";

describe("workspace modes", () => {
  beforeEach(() => {
    useLayoutStore.setState({ mode: "working" });
  });

  it("exposes working, history, compare, manage and inspect navigation", () => {
    render(<ModeSwitcher />);
    fireEvent.click(screen.getByRole("button", { name: "Compare" }));
    expect(useLayoutStore.getState().mode).toBe("compare");
    expect(screen.getByRole("button", { name: "Compare" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Manage" }));
    expect(useLayoutStore.getState().mode).toBe("manage");
    expect(screen.getByRole("button", { name: "Manage" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Inspect" }));
    expect(useLayoutStore.getState().mode).toBe("inspect");
    expect(screen.getByRole("button", { name: "Inspect" })).toHaveAttribute("aria-pressed", "true");
  });
});
