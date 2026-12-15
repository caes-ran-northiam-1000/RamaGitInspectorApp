// Mirrors rama_core::repository::RepoInfo and recent list items.
export type RepoKind = "normal" | "bare" | "linked_worktree";

export interface RepoInfo {
  path: string;
  name: string;
  kind: RepoKind;
  git_dir: string;
  common_dir: string;
  head_branch: string | null;
  head_oid: string | null;
  unborn: boolean;
  detached: boolean;
  read_only: boolean;
}

export interface RecentItem {
  path: string;
  name: string;
  pinned: boolean;
  last_opened_unix: number;
}

export interface ConfigEntry {
  key: string;
  value: string;
  origin: string;
  scope: string;
}
