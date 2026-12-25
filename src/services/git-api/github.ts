import { call } from "./client";
import type {
  CreatedIssue,
  CreatedPullRequest,
  CreatedRepo,
  GitHubIssue,
  GitHubPullRequest,
  GitHubRepositorySummary,
  GitHubUser,
  MigrationPlan,
  GitHubDeviceFlow,
  OAuthGitHubRepository,
  OAuthGitHubPullRequest,
  OAuthGitHubBranch,
  OAuthGitHubIssue,
  OAuthGitHubCreatedIssue,
  OAuthGitHubIssueComment,
  OAuthGitHubWorkflowRun,
  OAuthGitHubMergeResult,
  Owner,
  RemoteStrategy,
  RepoResponse,
  VerifyReport,
} from "../../types/github";

export interface MigrationTargetArgs {
  owner: string;
  repo_name: string;
  use_ssh: boolean;
}

export const githubAccount = () => call<GitHubUser | null>("github_account");
export const githubOwners = () => call<{ user: GitHubUser; owners: Owner[] }>("github_owners");
export const createRepository = (owner: string, ownerIsOrg: boolean, name: string, isPrivate: boolean, description: string | null) =>
  call<RepoResponse>("github_create_repository", { owner, ownerIsOrg, name, private: isPrivate, description });
export const githubCreateRepository = (owner: string, ownerIsOrg: boolean, name: string, isPrivate: boolean, description: string | null) =>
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

// Repository creation helper functions
export const checkGitRepo = (repo: string) => call<boolean>("git_check_repo", { repo });
export const initGitRepo = (repo: string) => call<void>("git_init", { repo });
export const createGitIgnore = (repo: string, template: string) => call<void>("git_create_gitignore", { repo, template });
export const createReadme = (repo: string, name: string, description: string) => call<void>("git_create_readme", { repo, name, description });
export const addRemote = (repo: string, name: string, url: string) => call<void>("git_add_remote", { repo, name, url });
export const stageAll = (repo: string) => call<void>("git_stage_all", { repo });
export const commit = (repo: string, message: string) => call<void>("git_commit", { repo, message });
export const push = (repo: string, remote: string, branch: string) => call<void>("git_push", { repo, remote, branch });
export const getCurrentBranch = (repo: string) => call<string>("git_get_current_branch", { repo });
export const setUpstream = (repo: string, remote: string, branch: string) => call<void>("git_set_upstream", { repo, remote, branch });
export const parseRemoteUrl = (url: string) => call<{ owner: string; repo: string } | null>("gh_parse_remote_url", { url });


export const openGitHubTerminal = (repo: string) => call<void>("gh_open_terminal", { repo });


// Keychain-backed GitHub OAuth Device Flow and Cloud REST operations.
export const githubCheckAuth = () => call<GitHubUser | null>("github_check_auth");
export const githubRepositoryAccess = (owner: string, repo: string) =>
  call<OAuthGitHubRepositoryAccess>("github_repository_access", { owner, repo });
export const githubStartDeviceFlow = () => call<GitHubDeviceFlow>("github_start_device_flow");
export const githubPollToken = (deviceCode: string, interval: number, expiresIn: number) =>
  call<GitHubUser>("github_poll_token", { deviceCode, interval, expiresIn });
export const githubLogout = () => call<void>("github_logout");
export const githubListRepos = () => call<OAuthGitHubRepository[]>("github_list_repos");
export const githubCreateRepo = (name: string, description: string, isPrivate: boolean) =>
  call<OAuthGitHubRepository>("github_create_repo", { name, description, isPrivate });
export const githubListPrs = (owner: string, repo: string, state: "open" | "closed" | "all") =>
  call<OAuthGitHubPullRequest[]>("github_list_prs", { owner, repo, state });
export const githubCreatePr = (
  owner: string, repo: string, title: string, body: string, head: string, base: string, draft: boolean,
) => call<OAuthGitHubPullRequest>("github_create_pr", { owner, repo, title, body, head, base, draft });
export const githubMergePr = (
  owner: string, repo: string, prNumber: number, mergeMethod: "merge" | "squash" | "rebase", commitTitle: string | null,
) => call<OAuthGitHubMergeResult>("github_merge_pr", { owner, repo, prNumber, mergeMethod, commitTitle });
export const githubListBranches = (owner: string, repo: string) =>
  call<OAuthGitHubBranch[]>("github_list_branches", { owner, repo });
export const githubListIssues = (owner: string, repo: string, state: "open" | "closed" | "all" = "open") =>
  call<OAuthGitHubIssue[]>("github_list_issues", { owner, repo, state });
export const githubSetIssueState = (owner: string, repo: string, issueNumber: number, state: "open" | "closed") =>
  call<OAuthGitHubIssue>("github_set_issue_state", { owner, repo, issueNumber, state });
export const githubPostIssueComment = (owner: string, repo: string, issueNumber: number, body: string) =>
  call<OAuthGitHubIssueComment>("github_post_issue_comment", { owner, repo, issueNumber, body });
export const githubListWorkflowRuns = (owner: string, repo: string) =>
  call<OAuthGitHubWorkflowRun[]>("github_list_workflow_runs", { owner, repo });
export const githubCloneRepo = (
  cloneUrl: string, localTargetDir: string, name: string, depth: number | null, opId: string,
) => call<string>("github_clone_repo", { cloneUrl, localTargetDir, name, depth, opId });

export const githubCreateOAuthIssue = (
  owner: string,
  repo: string,
  title: string,
  body: string,
  labels: string[] = [],
) => call<OAuthGitHubCreatedIssue>("github_oauth_create_issue", { owner, repo, title, body, labels });

import type {
  OAuthGitHubPullRequestFile, OAuthGitHubReview, OAuthGitHubReviewComment,
  OAuthGitHubInlineReviewComment,
  OAuthGitHubWorkflow,
  OAuthGitHubWorkflowJob,
  OAuthGitHubRepositoryAccess,
  OAuthGitHubWorkflowArtifact,
  OAuthGitHubWorkflowArtifactInspection,
  OAuthGitHubWorkflowJobLog,
  OAuthGitHubReviewThread,
  OAuthGitHubReviewThreadResolution,
} from "../../types/github";

export const githubPrFiles = (owner: string, repo: string, prNumber: number) =>
  call<OAuthGitHubPullRequestFile[]>("github_pr_files", { owner, repo, prNumber });
export const githubPrReviews = (owner: string, repo: string, prNumber: number) =>
  call<OAuthGitHubReview[]>("github_pr_reviews", { owner, repo, prNumber });
export const githubPrReviewComments = (owner: string, repo: string, prNumber: number) =>
  call<OAuthGitHubReviewComment[]>("github_pr_review_comments", { owner, repo, prNumber });
export const githubPrReviewThreads = (owner: string, repo: string, prNumber: number) =>
  call<OAuthGitHubReviewThread[]>("github_pr_review_threads", { owner, repo, prNumber });
export const githubSetPrReviewThreadResolved = (threadId: string, resolved: boolean) =>
  call<OAuthGitHubReviewThreadResolution>("github_set_pr_review_thread_resolved", { threadId, resolved });
export const githubReplyPrComment = (owner: string, repo: string, prNumber: number, commentId: number, body: string) =>
  call<OAuthGitHubReviewComment>("github_reply_pr_comment", { owner, repo, prNumber, commentId, body });
export const githubSubmitPrReview = (
  owner: string, repo: string, prNumber: number,
  event: "COMMENT" | "APPROVE" | "REQUEST_CHANGES", body: string,
  comments: OAuthGitHubInlineReviewComment[],
) => call<OAuthGitHubReview>("github_submit_pr_review", { owner, repo, prNumber, event, body, comments });
export const githubRequestPrReviewers = (owner: string, repo: string, prNumber: number, reviewers: string[]) =>
  call<void>("github_request_pr_reviewers", { owner, repo, prNumber, reviewers });
export const githubListWorkflows = (owner: string, repo: string) =>
  call<OAuthGitHubWorkflow[]>("github_list_workflows", { owner, repo });
export const githubListWorkflowJobs = (owner: string, repo: string, runId: number) =>
  call<OAuthGitHubWorkflowJob[]>("github_list_workflow_jobs", { owner, repo, runId });
export const githubListWorkflowArtifacts = (owner: string, repo: string, runId: number) =>
  call<OAuthGitHubWorkflowArtifact[]>("github_list_workflow_artifacts", { owner, repo, runId });
export const githubDownloadWorkflowArtifact = (owner: string, repo: string, artifactId: number, destinationPath: string) =>
  call<string>("github_download_workflow_artifact", { owner, repo, artifactId, destinationPath });
export const githubInspectWorkflowArtifactArchive = (archivePath: string) =>
  call<OAuthGitHubWorkflowArtifactInspection>("github_inspect_workflow_artifact_archive", { archivePath });
export const githubGetWorkflowJobLogs = (owner: string, repo: string, jobId: number) =>
  call<OAuthGitHubWorkflowJobLog>("github_get_workflow_job_logs", { owner, repo, jobId });
export const githubRerunWorkflow = (owner: string, repo: string, runId: number, failedOnly: boolean) =>
  call<void>("github_rerun_workflow", { owner, repo, runId, failedOnly });
export const githubCancelWorkflow = (owner: string, repo: string, runId: number) =>
  call<void>("github_cancel_workflow", { owner, repo, runId });
export const githubDispatchWorkflow = (owner: string, repo: string, workflowId: string, branch: string, inputs: Record<string, unknown>) =>
  call<void>("github_dispatch_workflow", { owner, repo, workflowId, branch, inputs });
