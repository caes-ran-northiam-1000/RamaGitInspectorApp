// Mirrors rama_core::error::CoreError. Every backend failure arrives in this shape.
export type ErrorKind =
  | "not_a_repository"
  | "invalid_input"
  | "not_found"
  | "not_allowed"
  | "git_missing"
  | "git_too_old"
  | "git_failed"
  | "dirty_tree"
  | "conflict"
  | "diverged_history"
  | "hook_failed"
  | "authentication"
  | "permission"
  | "network"
  | "remote_rejected"
  | "rate_limited"
  | "cancelled"
  | "io"
  | "github_api"
  | "unknown";

export interface CoreError {
  kind: ErrorKind;
  message: string;
  details: string | null;
  suggested_actions: string[];
  recoverable: boolean;
}

export function isCoreError(value: unknown): value is CoreError {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    "message" in value &&
    typeof (value as CoreError).message === "string"
  );
}
