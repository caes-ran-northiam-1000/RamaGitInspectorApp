import { call } from "./client";
import type {
  CreatedIssue,
  CreatedPullRequest,
  CreatedRepo,
  DeviceCode,
  GitHubIssue,
  GitHubPullRequest,
  GitHubRepositorySummary,
  GitHubUser,
  MigrationPlan,
  Owner,
  RemoteStrategy,
  SignInStatus,
  VerifyReport,
} from "../../types/github";

export interface OwnerList {
  user: GitHubUser;
  owners: Owner[];
}

export interface MigrationTargetArgs {
  owner: string;
  repo_name: string;
  use_ssh: boolean;
}

export const signInStart = () => call<DeviceCode>("github_sign_in_start");
export const signInPoll = (deviceCode: string) => call<SignInStatus>("github_sign_in_poll", { deviceCode });
export const githubAccount = () => call<GitHubUser | null>("github_account");
export const signOut = () => call<void>("github_sign_out");
export const githubOwners = () => call<OwnerList>("github_owners");
export const createRepository = (owner: string, ownerIsOrg: boolean, name: string, isPrivate: boolean, description: string | null) =>
  call<CreatedRepo>("github_create_repository", { owner, ownerIsOrg, name, private: isPrivate, description });
export const migrationPlan = (repo: string, target: MigrationTargetArgs, strategy: RemoteStrategy, refs: string[]) =>
  call<MigrationPlan>("github_migration_plan", { repo, target, strategy, refs });
export const migrate = (
  repo: string,
  request: { target: MigrationTargetArgs; strategy: RemoteStrategy; backup_previous: boolean; refs: string[]; op_id: string },
) => call<{ remote: string; pushed: number; verify: VerifyReport }>("github_migrate", { repo, request });


export const githubRepositories = () => call<GitHubRepositorySummary[]>("github_repositories");
export const githubIssues = (repository: string, stateFilter: "open" | "closed" | "all") =>
  call<GitHubIssue[]>("github_issues", { repository, stateFilter });
export const githubPullRequests = (repository: string, stateFilter: "open" | "closed" | "all") =>
  call<GitHubPullRequest[]>("github_pull_requests", { repository, stateFilter });
export const githubCreateIssue = (repository: string, title: string, body: string) =>
  call<CreatedIssue>("github_create_issue", { repository, title, body });
export const githubCreatePullRequest = (
  repository: string, title: string, head: string, base: string, body: string, draft: boolean,
) => call<CreatedPullRequest>("github_create_pull_request", {
  repository, title, head, base, body, draft,
});

