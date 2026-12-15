import { beforeEach, describe, expect, it } from "vitest";
import { useSelectionStore } from "../../stores/selectionStore";

describe("multi-repository selection state", () => {
  beforeEach(() => useSelectionStore.setState({
    repoPath: null, tabs: [], file: null, commit: null, historyPath: null,
  }));

  it("restores each repository's selected file and commit when switching tabs", () => {
    const store = useSelectionStore.getState();
    store.setRepo("/repos/alpha", "Alpha");
    store.selectFile({ path: "src/index.ts", staged: false });
    store.selectCommit("alpha-commit");
    useSelectionStore.getState().setRepo("/repos/beta", "Beta");
    useSelectionStore.getState().selectFile({ path: "README.md", staged: true });
    useSelectionStore.getState().setRepo("/repos/alpha");

    expect(useSelectionStore.getState().repoPath).toBe("/repos/alpha");
    expect(useSelectionStore.getState().file).toEqual({ path: "src/index.ts", staged: false });
    expect(useSelectionStore.getState().commit).toBe("alpha-commit");
  });

  it("closes the active tab and activates a remaining repository", () => {
    useSelectionStore.getState().setRepo("/repos/alpha", "Alpha");
    useSelectionStore.getState().setRepo("/repos/beta", "Beta");
    useSelectionStore.getState().closeRepo("/repos/beta");

    expect(useSelectionStore.getState().repoPath).toBe("/repos/alpha");
    expect(useSelectionStore.getState().tabs.map((tab) => tab.path)).toEqual(["/repos/alpha"]);
  });
});
