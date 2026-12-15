import { describe, expect, it } from "vitest";
import { t } from "../../i18n";

describe("i18n", () => {
  it("returns the English string", () => {
    expect(t("theme.dark")).toBe("Dark");
  });

  it("substitutes variables", () => {
    expect(t("action.copied", {})).toBe("Copied");
  });
});
