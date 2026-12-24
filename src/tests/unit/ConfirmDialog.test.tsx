import { render } from "@testing-library/react";
import { screen } from "@testing-library/dom";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "../../components/dialogs/ConfirmDialog";
import { useDialogStore } from "../../stores/dialogStore";

describe("ConfirmDialog", () => {
  beforeEach(() => {
    useDialogStore.setState({ open: null, confirm: null });
  });

  it("runs the action after confirmation", async () => {
    const action = vi.fn();
    useDialogStore.setState({
      open: "confirm",
      confirm: { title: "Discard changes?", description: "This cannot be undone.", confirmLabel: "Discard", destructive: true, onConfirm: action },
    } as never);
    render(<ConfirmDialog />);
    await userEvent.click(screen.getByRole("button", { name: "Discard" }));
    expect(action).toHaveBeenCalledTimes(1);
  });
});
