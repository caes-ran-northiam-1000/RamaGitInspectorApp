export type FindingSeverity = "critical" | "warning" | "info";
export interface SecurityFinding {
  code: string;
  severity: FindingSeverity;
  title: string;
  path: string | null;
  detail: string;
  recommendation: string;
}
export interface RepositoryHealth {
  branch: string | null;
  commit_count: number;
  local_branches: number;
  remote_branches: number;
  remote_count: number;
  tag_count: number;
  tracked_files: number;
  staged_files: number;
  unstaged_files: number;
  untracked_files: number;
  conflicted_files: number;
  shallow: boolean;
  object_store_bytes: number;
  scan_incomplete: boolean;
  findings: SecurityFinding[];
}

export interface QualityFinding {
  severity: "critical" | "warning" | "info";
  code: string;
  title: string;
  path: string | null;
  detail: string;
  recommendation: string;
}
export interface RepositoryQuality {
  score: number;
  manifest_count: number;
  lockfile_count: number;
  workflow_count: number;
  findings: QualityFinding[];
}
