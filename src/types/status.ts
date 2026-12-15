// Mirrors rama_core::status::StatusSnapshot and parse::status_v2 types.
export type ChangeKind =
  | "modified"
  | "added"
  | "deleted"
  | "renamed"
  | "copied"
  | "type_changed"
  | "unmerged"
  | "untracked";

export interface EntryRecord {
  path: string;
  orig_path: string | null;
  staged: ChangeKind | null;
  unstaged: ChangeKind | null;
  untracked: boolean;
  conflicted: boolean;
  submodule: boolean;
}

export interface BranchHeader {
  oid: string | null;
  head: string | null;
  upstream: string | null;
  ahead: number;
  behind: number;
}

export interface InProgress {
  merge: boolean;
  rebase: boolean;
  cherry_pick: boolean;
  revert: boolean;
}

export interface StatusSnapshot {
  branch: BranchHeader;
  staged: EntryRecord[];
  unstaged: EntryRecord[];
  untracked: EntryRecord[];
  conflicted: EntryRecord[];
  in_progress: InProgress;
  clean: boolean;
}
