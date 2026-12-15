// Mirrors rama_core::parse::log::CommitSummary and history results.
export interface CommitSummary {
  sha: string;
  short_sha: string;
  parents: string[];
  author_name: string;
  author_email: string;
  author_unix: number;
  refs: string[];
  signature: string;
  subject: string;
}
export interface ChangedFile {
  status: string;
  path: string;
  old_path: string | null;
}
export interface CommitDetail {
  summary: CommitSummary;
  body: string;
  files: ChangedFile[];
}
export interface BlameLine {
  line_number: number;
  sha: string;
  short_sha: string;
  author: string;
  author_email: string;
  author_unix: number;
  summary: string;
  content: string;
}
export interface CompareResult {
  left: string;
  right: string;
  merge_base: string | null;
  left_only: number;
  right_only: number;
  files: import("./diff").FileDiff[];
}
