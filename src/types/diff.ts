// Mirrors rama_core::diff types.
export type LineKind = "context" | "add" | "remove" | "no_newline";

export interface DiffLine {
  kind: LineKind;
  old_no: number | null;
  new_no: number | null;
  text: string;
}

export interface Hunk {
  index: number;
  header: string;
  old_start: number;
  old_lines: number;
  new_start: number;
  new_lines: number;
  additions: number;
  deletions: number;
  lines: DiffLine[];
}

export interface FileDiff {
  path: string;
  old_path: string | null;
  is_binary: boolean;
  is_new: boolean;
  is_deleted: boolean;
  is_rename: boolean;
  hunks: Hunk[];
}
