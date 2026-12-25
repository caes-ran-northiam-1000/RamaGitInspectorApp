// Mirrors rama_core::github models and migration types.
export interface GitHubUser {
  login: string;
  id: number;
  name: string | null;
  avatar_url: string | null;
}

export interface Owner {
  login: string;
  kind: "user" | "organization";
}

export type RemoteStrategy =
  | { kind: "replace_origin" }
  | { kind: "add_named"; name: string }
  | { kind: "rename_origin"; backup_name: string };

export interface RefPlan {
  name: string;
  local_oid: string;
  remote_oid: string | null;
  action: { action: "create" } | { action: "up_to_date" } | { action: "skip"; reason: string };
}

export interface MigrationPlan {
  target_url: string;
  remote_name: string;
  previous_origin_url: string | null;
  remote_ref_count: number;
  blockers: string[];
  refs: RefPlan[];
}

export interface VerifyReport {
  ok: boolean;
  checked: number;
  mismatches: string[];
}

export interface CreatedRepo {
  full_name: string;
  html_url: string;
  clone_url: string;
  ssh_url: string;
  default_branch: string | null;
  private: boolean;
}

export interface RepoResponse {
  full_name: string;
  html_url: string;
  clone_url: string;
  ssh_url: string;
  default_branch: string | null;
  private: boolean;
}


export interface GitHubRepositorySummary {
  full_name: string;
  html_url: string;
  description: string | null;
  private: boolean;
  default_branch: string | null;
}
export interface GitHubIssue {
  number: number;
  title: string;
  state: string;
  html_url: string;
  body: string | null;
  user: { login: string; avatar_url: string | null };
  labels: { name: string; color: string }[];
}
export interface GitHubPullRequest {
  number: number;
  title: string;
  state: string;
  html_url: string;
  body: string | null;
  user: { login: string; avatar_url: string | null };
  head: { ref: string; sha: string };
  base: { ref: string; sha: string };
  draft: boolean;
  merged: boolean;
}
export interface CreatedIssue {
  number: number;
  html_url: string;
  title: string;
  state: string;
}
export interface CreatedPullRequest {
  number: number;
  html_url: string;
  title: string;
  state: string;
  draft: boolean;
}


// OAuth Device Flow response. device_code is temporary and never contains the access token.
export interface GitHubDeviceFlow {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export interface OAuthGitHubRepositoryAccess {
  full_name: string;
  default_branch: string | null;
  archived: boolean;
  permissions: { admin: boolean; maintain: boolean; push: boolean; triage: boolean; pull: boolean };
}

export interface OAuthGitHubRepository {
  name: string;
  full_name: string;
  owner: string;
  private: boolean;
  description: string | null;
  default_branch: string | null;
  clone_url: string;
  html_url: string;
  updated_at: string;
  open_issues_count: number;
}

export interface OAuthGitHubActor {
  login: string;
  avatar_url: string | null;
}

export interface OAuthGitHubPullRequest {
  number: number;
  title: string;
  state: string;
  html_url: string;
  body: string | null;
  user: OAuthGitHubActor;
  head: { ref: string; sha: string };
  base: { ref: string; sha: string };
  draft: boolean;
  merged: boolean;
  created_at: string;
}

export interface OAuthGitHubBranch {
  name: string;
  sha: string;
  protected: boolean;
}

export interface OAuthGitHubLabel {
  name: string;
  color: string;
}

export interface OAuthGitHubIssue {
  number: number;
  title: string;
  state: string;
  html_url: string;
  body: string | null;
  user: OAuthGitHubActor;
  labels: OAuthGitHubLabel[];
  created_at: string;
}

export interface OAuthGitHubWorkflowRun {
  id: number;
  name: string | null;
  display_title: string;
  head_branch: string;
  event: string;
  status: string;
  conclusion: string | null;
  html_url: string;
  created_at: string;
  updated_at: string;
  run_number: number;
}

export interface OAuthGitHubMergeResult {
  sha: string;
  merged: boolean;
  message: string;
}

export interface OAuthGitHubCreatedIssue {
  number: number;
  title: string;
  state: string;
  html_url: string;
}

export interface OAuthGitHubPullRequestFile {
  filename: string;
  status: string;
  additions: number;
  deletions: number;
  changes: number;
  patch: string | null;
}
export interface OAuthGitHubReview {
  id: number;
  user: OAuthGitHubActor;
  state: string;
  body: string | null;
  submitted_at: string | null;
  html_url: string | null;
}
export interface OAuthGitHubReviewComment {
  id: number;
  in_reply_to_id?: number | null;
  user: OAuthGitHubActor;
  path: string;
  line: number | null;
  original_line: number | null;
  body: string;
  created_at: string;
  html_url: string;
}
export interface OAuthGitHubInlineReviewComment {
  path: string;
  line: number;
  side: "LEFT" | "RIGHT";
  start_line?: number;
  start_side?: "LEFT" | "RIGHT";
  body: string;
}
export interface OAuthGitHubWorkflow {
  id: number;
  name: string;
  path: string;
  state: string;
  html_url: string;
}
export interface OAuthGitHubWorkflowStep {
  name: string;
  status: string;
  conclusion: string | null;
  number: number;
  started_at: string | null;
  completed_at: string | null;
}
export interface OAuthGitHubWorkflowArtifact {
  id: number;
  name: string;
  size_in_bytes: number;
  expired: boolean;
  created_at: string | null;
  expires_at: string | null;
}
export interface OAuthGitHubWorkflowJobLog {
  content: string;
  truncated: boolean;
}
export interface OAuthGitHubWorkflowJob {
  id: number;
  name: string;
  status: string;
  conclusion: string | null;
  started_at: string | null;
  completed_at: string | null;
  html_url: string;
  steps: OAuthGitHubWorkflowStep[];
}


export interface OAuthGitHubReviewThreadComment {
  id: string;
  database_id: number | null;
  body: string;
  created_at: string | null;
  url: string | null;
  author_login: string | null;
}

export interface OAuthGitHubReviewThread {
  id: string;
  is_resolved: boolean;
  is_outdated: boolean;
  path: string;
  line: number | null;
  start_line: number | null;
  comments: OAuthGitHubReviewThreadComment[];
}

export interface OAuthGitHubReviewThreadResolution {
  thread_id: string;
  is_resolved: boolean;
}


export interface OAuthGitHubIssueComment {
  id: number;
  body: string;
  html_url: string;
  created_at: string;
}


export interface OAuthGitHubWorkflowArtifactEntry {
  name: string;
  compressed_size_bytes: number;
  size_bytes: number;
  compression_method: number;
  is_directory: boolean;
  is_symlink: boolean;
  encrypted: boolean;
  unsafe_path: boolean;
  suspicious_compression: boolean;
}

export interface OAuthGitHubWorkflowArtifactInspection {
  archive_path: string;
  archive_size_bytes: number;
  entry_count: number;
  total_uncompressed_bytes: number;
  has_encrypted_entries: boolean;
  has_unsafe_paths: boolean;
  has_symlinks: boolean;
  entries: OAuthGitHubWorkflowArtifactEntry[];
}
