//! Tauri command boundary for the Keychain-backed GitHub OAuth service.

use super::CmdResult;
use crate::commands::sync::progress_sink_for;
use crate::github_auth;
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
pub fn github_logout() -> CmdResult<()> {
    service::logout()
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
) -> CmdResult<Vec<service::GitHubIssue>> {
    service::list_issues(&owner, &repo).await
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
