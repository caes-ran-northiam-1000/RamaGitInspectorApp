import type { CoreError, ErrorKind } from "../types/errors";

/** What to try when the backend gave no suggestions. Kept short and plain. */
const DEFAULT_ACTIONS: Partial<Record<ErrorKind, string[]>> = {
  dirty_tree: ["Commit or stash your changes, then try again"],
  conflict: ["Resolve the conflicts in the Conflict assistant", "Or abort the operation"],
  diverged_history: ["Fetch the remote and compare the branches", "Pull or rebase before pushing"],
  network: ["Check your connection", "Try again in a moment"],
  authentication: ["Sign in again from the GitHub section"],
  permission: ["Check that the app can read the folder", "Check repository permissions"],
  git_too_old: ["Update Git to 2.31 or newer"],
  git_missing: ["Install Git (Xcode Command Line Tools or Homebrew)"],
  not_a_repository: ["Choose a folder that contains a Git repository"],
  remote_rejected: ["Check the branch protection rules on the remote"],
  rate_limited: ["Wait a few minutes before trying again"],
};

/** Returns the suggestions to show: the backend's own when present, otherwise a sensible default. */
export function suggestionsFor(error: CoreError): string[] {
  if (error.suggested_actions.length > 0) return error.suggested_actions;
  return DEFAULT_ACTIONS[error.kind] ?? ["Check the operation journal for details"];
}

const TOKEN_SHAPE = /(gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g;
const URL_USERINFO = /(:\/\/)[^@/\s]+@/g;

/** Redacts credentials again on the way out, in case anything slipped past the engine. */
export function redactForCopy(text: string): string {
  return text.replace(URL_USERINFO, "$1[redacted]@").replace(TOKEN_SHAPE, "[redacted-token]");
}

export interface DiagnosticsInput {
  appVersion: string;
  platform: string;
  gitVersion: string | null;
  error?: CoreError;
  journal: { at_unix: number; args: string[]; exit_code: number | null; summary: string; duration_ms: number }[];
}

/** Plain-text report for a bug report. Contains no token or password, and no file contents. */
export function buildDiagnostics(input: DiagnosticsInput): string {
  const lines: string[] = [
    "Rama Git Inspector App diagnostics",
    `App version: ${input.appVersion}`,
    `Platform: ${input.platform}`,
    `Git: ${input.gitVersion ?? "not detected"}`,
  ];
  if (input.error) {
    lines.push("", "Last error:", `  kind: ${input.error.kind}`, `  message: ${input.error.message}`);
    if (input.error.details) lines.push(`  details: ${input.error.details}`);
  }
  lines.push("", `Recent operations (${input.journal.length}):`);
  for (const entry of input.journal) {
    const when = new Date(entry.at_unix * 1000).toISOString();
    const exit = entry.exit_code === null ? "-" : String(entry.exit_code);
    lines.push(`  ${when}  exit=${exit}  ${entry.duration_ms}ms  git ${entry.args.join(" ")}  ${entry.summary}`);
  }
  return redactForCopy(lines.join("\n"));
}
