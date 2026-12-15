import { describe, expect, it } from "vitest";
import { nameFromUrl } from "../../components/dialogs/CloneDialog";
import { validateName } from "../../features/github/migration/validation";

describe("nameFromUrl", () => {
  it("derives the folder name from common clone URL forms", () => {
    expect(nameFromUrl("https://github.com/acme/app.git")).toBe("app");
    expect(nameFromUrl("git@github.com:acme/tools.git/")).toBe("tools");
  });
});

describe("validateName", () => {
  it("accepts GitHub-safe names and rejects others", () => {
    expect(validateName("rama-inspector_2")).toBeNull();
    expect(validateName("has space")).not.toBeNull();
    expect(validateName("name.git")).not.toBeNull();
    expect(validateName("")).not.toBeNull();
  });
});
