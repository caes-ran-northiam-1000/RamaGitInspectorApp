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

export interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export type SignInStatus =
  | { status: "pending" }
  | { status: "slow_down"; interval: number }
  | { status: "expired" }
  | { status: "denied" }
  | { status: "signed_in"; user: GitHubUser };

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
