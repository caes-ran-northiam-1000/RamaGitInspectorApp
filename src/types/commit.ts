// Mirrors rama_core::parse::log::CommitSummary and history::CommitDetail.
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
