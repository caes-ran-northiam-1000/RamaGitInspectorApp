//! Tauri command boundary for the Keychain-backed GitHub OAuth service.

use super::CmdResult;
use crate::commands::sync::progress_sink_for;
use crate::github_oauth_service as service;
use crate::state::AppContext;
use rama_core::sync::{self, CloneOptions};
use std::path::PathBuf;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn github_start_device_flow() -> CmdResult<service::DeviceFlowResponse> {
    service::start_device_flow().await
}

#[tauri::command]
pub async fn github_poll_token(
    device_code: String,
    interval: u64,
    expires_in: u64,
) -> CmdResult<rama_core::github::models::GitHubUser> {
    service::poll_device_flow(&device_code, interval, expires_in).await
}

#[tauri::command]
pub async fn github_check_auth() -> CmdResult<Option<rama_core::github::models::GitHubUser>> {
    service::check_auth().await
}

#[tauri::command]
pub async fn github_repository_access(
    owner: String,
    repo: String,
) -> CmdResult<service::GitHubRepositoryAccess> {
    service::repository_access(&owner, &repo).await
}

#[tauri::command]
pub async fn github_logout() -> CmdResult<()> {
    service::logout().await
}

#[tauri::command]
pub async fn github_list_repos() -> CmdResult<Vec<service::GitHubRepository>> {
    service::list_repositories().await
}

#[tauri::command]
pub async fn github_create_repo(
    name: String,
    description: Option<String>,
    is_private: bool,
) -> CmdResult<service::GitHubRepository> {
    service::create_repository(&name, description.as_deref(), is_private).await
}

#[tauri::command]
pub async fn github_list_prs(
    owner: String,
    repo: String,
    state: String,
) -> CmdResult<Vec<service::GitHubPullRequest>> {
    service::list_pull_requests(&owner, &repo, &state).await
}

#[tauri::command]
pub async fn github_create_pr(
    owner: String,
    repo: String,
    title: String,
    body: String,
    head: String,
    base: String,
    draft: bool,
) -> CmdResult<service::GitHubPullRequest> {
    service::create_pull_request(&owner, &repo, &title, &body, &head, &base, draft).await
}

#[tauri::command]
pub async fn github_merge_pr(
    owner: String,
    repo: String,
    pr_number: u64,
    merge_method: String,
    commit_title: Option<String>,
) -> CmdResult<service::MergeResult> {
    service::merge_pull_request(
        &owner,
        &repo,
        pr_number,
        &merge_method,
        commit_title.as_deref(),
    )
    .await
}

#[tauri::command]
pub async fn github_list_branches(
    owner: String,
    repo: String,
) -> CmdResult<Vec<service::GitHubBranch>> {
    service::list_branches(&owner, &repo).await
}

#[tauri::command]
pub async fn github_oauth_create_issue(
    owner: String,
    repo: String,
    title: String,
    body: String,
    labels: Vec<String>,
) -> CmdResult<service::GitHubIssue> {
    service::create_issue(&owner, &repo, &title, &body, &labels).await
}

#[tauri::command]
pub async fn github_list_issues(
    owner: String,
    repo: String,
    state: String,
) -> CmdResult<Vec<service::GitHubIssue>> {
    service::list_issues(&owner, &repo, &state).await
}

#[tauri::command]
pub async fn github_set_issue_state(
    owner: String,
    repo: String,
    issue_number: u64,
    state: String,
) -> CmdResult<service::GitHubIssue> {
    service::set_issue_state(&owner, &repo, issue_number, &state).await
}

#[tauri::command]
pub async fn github_post_issue_comment(
    owner: String,
    repo: String,
    issue_number: u64,
    body: String,
) -> CmdResult<service::GitHubIssueComment> {
    service::post_issue_comment(&owner, &repo, issue_number, &body).await
}

#[tauri::command]
pub async fn github_list_workflow_runs(
    owner: String,
    repo: String,
) -> CmdResult<Vec<service::GitHubWorkflowRun>> {
    service::list_workflow_runs(&owner, &repo).await
}

/// Clones a GitHub HTTPS remote through the existing Git engine. The Git
/// askpass helper reads the access token from Keychain; it never enters args.
#[tauri::command]
pub async fn github_clone_repo(
    app: AppHandle,
    state: State<'_, AppContext>,
    clone_url: String,
    local_target_dir: String,
    name: String,
    depth: Option<u32>,
    op_id: String,
) -> CmdResult<String> {
    sync::validate_remote_url(&clone_url)?;
    let parent = PathBuf::from(&local_target_dir);
    if !parent.is_dir() {
        return Err(rama_core::CoreError::new(
            rama_core::ErrorKind::NotFound,
            "Choose an existing destination folder before cloning.",
        ));
    }
    let env = crate::github_oauth_service::git_askpass_env_for_url(&clone_url).await?;
    let sink = progress_sink_for(&app, op_id.clone());
    let destination = sync::clone_repo(
        &state.runner,
        &clone_url,
        &parent,
        &name,
        CloneOptions {
            depth,
            op_id: Some(op_id),
            progress: Some(&sink),
            env,
        },
    )
    .await?;
    Ok(destination.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn github_pr_files(
    owner: String,
    repo: String,
    pr_number: u64,
) -> CmdResult<Vec<service::GitHubPullRequestFile>> {
    service::list_pull_request_files(&owner, &repo, pr_number).await
}

#[tauri::command]
pub async fn github_pr_reviews(
    owner: String,
    repo: String,
    pr_number: u64,
) -> CmdResult<Vec<service::GitHubReview>> {
    service::list_pull_request_reviews(&owner, &repo, pr_number).await
}

#[tauri::command]
pub async fn github_pr_review_comments(
    owner: String,
    repo: String,
    pr_number: u64,
) -> CmdResult<Vec<service::GitHubReviewComment>> {
    service::list_pull_request_review_comments(&owner, &repo, pr_number).await
}

#[tauri::command]
pub async fn github_pr_review_threads(
    owner: String,
    repo: String,
    pr_number: u64,
) -> CmdResult<Vec<service::GitHubReviewThread>> {
    service::list_pull_request_review_threads(&owner, &repo, pr_number).await
}

#[tauri::command]
pub async fn github_set_pr_review_thread_resolved(
    thread_id: String,
    resolved: bool,
) -> CmdResult<service::GitHubReviewThreadResolution> {
    service::set_pull_request_review_thread_resolved(&thread_id, resolved).await
}

#[tauri::command]
pub async fn github_reply_pr_comment(
    owner: String,
    repo: String,
    pr_number: u64,
    comment_id: u64,
    body: String,
) -> CmdResult<service::GitHubReviewComment> {
    service::reply_to_review_comment(&owner, &repo, pr_number, comment_id, &body).await
}

#[tauri::command]
pub async fn github_submit_pr_review(
    owner: String,
    repo: String,
    pr_number: u64,
    event: String,
    body: String,
    comments: Vec<service::GitHubInlineReviewComment>,
) -> CmdResult<service::GitHubReview> {
    service::submit_pull_request_review(&owner, &repo, pr_number, &event, &body, &comments).await
}

#[tauri::command]
pub async fn github_request_pr_reviewers(
    owner: String,
    repo: String,
    pr_number: u64,
    reviewers: Vec<String>,
) -> CmdResult<()> {
    service::request_pull_request_reviewers(&owner, &repo, pr_number, &reviewers).await
}

#[tauri::command]
pub async fn github_list_workflows(
    owner: String,
    repo: String,
) -> CmdResult<Vec<service::GitHubWorkflow>> {
    service::list_workflows(&owner, &repo).await
}

#[tauri::command]
pub async fn github_list_workflow_jobs(
    owner: String,
    repo: String,
    run_id: u64,
) -> CmdResult<Vec<service::GitHubWorkflowJob>> {
    service::list_workflow_jobs(&owner, &repo, run_id).await
}

#[tauri::command]
pub async fn github_list_workflow_artifacts(
    owner: String,
    repo: String,
    run_id: u64,
) -> CmdResult<Vec<service::GitHubWorkflowArtifact>> {
    service::list_workflow_artifacts(&owner, &repo, run_id).await
}

#[tauri::command]
pub async fn github_download_workflow_artifact(
    owner: String,
    repo: String,
    artifact_id: u64,
    destination_path: String,
) -> CmdResult<String> {
    service::download_workflow_artifact(&owner, &repo, artifact_id, &destination_path).await
}

#[tauri::command]
pub async fn github_inspect_workflow_artifact_archive(
    archive_path: String,
) -> CmdResult<service::GitHubWorkflowArtifactInspection> {
    service::inspect_workflow_artifact_archive(&archive_path)
}

#[tauri::command]
pub async fn github_get_workflow_job_logs(
    owner: String,
    repo: String,
    job_id: u64,
) -> CmdResult<service::GitHubWorkflowJobLog> {
    service::workflow_job_logs(&owner, &repo, job_id).await
}

#[tauri::command]
pub async fn github_rerun_workflow(
    owner: String,
    repo: String,
    run_id: u64,
    failed_only: bool,
) -> CmdResult<()> {
    service::rerun_workflow(&owner, &repo, run_id, failed_only).await
}

#[tauri::command]
pub async fn github_cancel_workflow(owner: String, repo: String, run_id: u64) -> CmdResult<()> {
    service::cancel_workflow(&owner, &repo, run_id).await
}

#[tauri::command]
pub async fn github_dispatch_workflow(
    owner: String,
    repo: String,
    workflow_id: String,
    branch: String,
    inputs: serde_json::Value,
) -> CmdResult<()> {
    service::dispatch_workflow(&owner, &repo, &workflow_id, &branch, inputs).await
}
