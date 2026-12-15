import { describe, expect, it } from "vitest";
import { buildFileTree, filterFilePaths } from "../../utils/fileTree";

describe("repository file tree", () => {
  it("groups nested paths into directories and sorts directories first", () => {
    const tree = buildFileTree(["src/app.ts", "README.md", "src/ui/button.tsx"]);
    expect(tree.map((node) => node.name)).toEqual(["src", "README.md"]);
    expect(tree[0].children.map((node) => node.name)).toEqual(["ui", "app.ts"]);
    expect(tree[0].children[0].children[0].path).toBe("src/ui/button.tsx");
  });

  it("filters by case-insensitive path substring", () => {
    expect(filterFilePaths(["src/App.tsx", "README.md"], "app")).toEqual(["src/App.tsx"]);
  });
});
