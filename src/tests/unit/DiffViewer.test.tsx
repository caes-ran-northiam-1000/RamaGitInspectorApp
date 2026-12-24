import { act, render } from "@testing-library/react";
import { fireEvent, screen } from "@testing-library/dom";
import { describe, expect, it, vi } from "vitest";
import { DiffViewer } from "../../components/diff/DiffViewer";
import type { FileDiff } from "../../types/diff";

const files: FileDiff[] = [{
  path: "src/example.ts",
  old_path: null,
  is_binary: false,
  is_new: false,
  is_deleted: false,
  is_rename: false,
  hunks: [{
    index: 0,
    header: "@@ -1,2 +1,2 @@",
    old_start: 1,
    old_lines: 2,
    new_start: 1,
    new_lines: 2,
    additions: 1,
    deletions: 1,
    lines: [
      { kind: "context", old_no: 1, new_no: 1, text: "const first = 1;" },
      { kind: "remove", old_no: 2, new_no: null, text: "const value = 2;" },
      { kind: "add", old_no: null, new_no: 2, text: "const value = 3;" },
    ],
  }],
}];

describe("DiffViewer layouts", () => {
  it("switches between unified and aligned side-by-side views", () => {
    render(<DiffViewer files={files} expandedFiles={new Set(["src/example.ts"])} expandedHunks={new Set(["src/example.ts:0"])} />);
    expect(screen.getByRole("region", { name: "Diff for src/example.ts" })).toHaveTextContent("const value = 2;");
    fireEvent.click(screen.getByRole("button", { name: "Side by side" }));
    expect(screen.getByText("Previous")).toBeInTheDocument();
    expect(screen.getByText("Working")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Diff for src/example.ts" })).toHaveTextContent("const value = 3;");
  });
});


describe("DiffViewer line staging", () => {
  it("passes only the selected changed-line indices to the backend action", async () => {
    const onApply = vi.fn();
    render(<DiffViewer files={files} expandedFiles={new Set(["src/example.ts"])} expandedHunks={new Set(["src/example.ts:0"])} lineAction={{ label: "Stage selected lines", unstage: false, onApply }} />);

    fireEvent.click(screen.getByRole("checkbox", { name: "Select removed line const value = 2;" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Select added line const value = 3;" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stage selected lines (2)" }));
    });

    expect(onApply).toHaveBeenCalledWith("src/example.ts", 0, [1, 2]);
  });
});
