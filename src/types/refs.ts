// Mirrors rama_core::branches::BranchInfo, tags::TagInfo, remotes, stashes, worktrees.
export interface BranchInfo {
  name: string;
  full_name: string;
  is_remote: boolean;
  is_current: boolean;
  oid: string;
  upstream: string | null;
  ahead: number;
  behind: number;
  gone: boolean;
  committed_unix: number;
  subject: string;
}

export interface TagInfo {
  name: string;
  oid: string;
  annotated: boolean;
  tagged_unix: number;
  subject: string;
}

export interface RemoteInfo {
  name: string;
  fetch_url: string;
  push_url: string | null;
}

export interface StashEntry {
  index: number;
  name: string;
  subject: string;
}

export interface WorktreeRecord {
  path: string;
  head: string | null;
  branch: string | null;
  bare: boolean;
  detached: boolean;
  locked: boolean;
  prunable: boolean;
}

export interface BackupRef {
  ref_name: string;
  oid: string;
  label: string;
  created_unix: number;
}
