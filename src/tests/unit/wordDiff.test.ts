import { describe, expect, it } from "vitest";
import { diffWords, tokenize } from "../../utils/wordDiff";

const text = (segs: { text: string }[]) => segs.map((s) => s.text).join("");

describe("wordDiff", () => {
  it("tokenizes so that joining tokens restores the line", () => {
    const line = "const x = foo(bar, 42);  // note";
    expect(tokenize(line).join("")).toBe(line);
  });

  it("marks only the changed word", () => {
    const { old, new: next } = diffWords("const count = 1;", "const total = 1;");
    expect(old.filter((s) => s.changed).map((s) => s.text)).toEqual(["count"]);
    expect(next.filter((s) => s.changed).map((s) => s.text)).toEqual(["total"]);
    expect(text(old)).toBe("const count = 1;");
    expect(text(next)).toBe("const total = 1;");
  });

  it("marks everything changed when nothing is shared", () => {
    const { old } = diffWords("abc", "xyz");
    expect(old.every((s) => s.changed)).toBe(true);
  });

  it("returns unchanged output for identical lines", () => {
    const { old, new: next } = diffWords("same line", "same line");
    expect(old.some((s) => s.changed)).toBe(false);
    expect(next.some((s) => s.changed)).toBe(false);
  });
});
