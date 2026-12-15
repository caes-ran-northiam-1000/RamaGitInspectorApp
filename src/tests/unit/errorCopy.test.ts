import { describe, expect, it } from "vitest";
import { buildDiagnostics, redactForCopy, suggestionsFor } from "../../utils/errorCopy";
import type { CoreError } from "../../types/errors";

const base: CoreError = { kind: "network", message: "Could not reach the remote.", details: null, suggested_actions: [], recoverable: true };

describe("suggestionsFor", () => {
  it("uses the backend's own suggestions when present", () => {
    expect(suggestionsFor({ ...base, suggested_actions: ["Do this"] })).toEqual(["Do this"]);
  });

  it("falls back to a default for the error kind", () => {
    expect(suggestionsFor(base)[0]).toMatch(/connection/i);
  });
});

describe("redaction and diagnostics", () => {
  const token = "ghp_" + "A".repeat(36);

  it("removes tokens and URL passwords", () => {
    const out = redactForCopy(`token ${token} at https://user:hunter2secret@github.com/x.git`);
    expect(out).not.toContain(token);
    expect(out).not.toContain("hunter2secret");
  });

  it("builds a report that contains no secrets from the journal or error", () => {
    const report = buildDiagnostics({
      appVersion: "1.0.0",
      platform: "macos",
      gitVersion: "git version 2.43.0",
      error: { ...base, details: `remote https://x:${token}@github.com/a/b` },
      journal: [{ at_unix: 1700000000, args: ["push", "origin", token], exit_code: 128, summary: "failed", duration_ms: 42 }],
    });
    expect(report).toContain("git version 2.43.0");
    expect(report).not.toContain(token);
  });
});
