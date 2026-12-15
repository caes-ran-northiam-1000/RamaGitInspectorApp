import { describe, expect, it } from "vitest";
import { baseName, plural, shortSha } from "../../utils/format";

describe("format helpers", () => {
  it("shortens a commit id to seven characters", () => {
    expect(shortSha("0123456789abcdef")).toBe("0123456");
  });

  it("pluralises by count", () => {
    expect(plural(1, "file")).toBe("1 file");
    expect(plural(2, "file")).toBe("2 files");
  });

  it("returns the last path segment", () => {
    expect(baseName("src/app/App.tsx")).toBe("App.tsx");
    expect(baseName("README.md")).toBe("README.md");
  });
});
