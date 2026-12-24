//! GitHub collaboration commands backed by the user's local GitHub CLI session.
//! Git transport and migration continue to use the local Git executable and its
//! configured credential helper or SSH agent. Rama owns no GitHub OAuth client.

use super::CmdResult;
use crate::events;
use crate::github_auth;
use crate::state::AppContext;
use rama_core::github::collaboration::{
    CreatedIssue, CreatedPullRequest, GitHubIssue, GitHubPullRequest, GitHubRepository,
};
use rama_core::github::models::{GitHubUser, Owner, RepoResponse};
use rama_core::github_cli;
use rama_core::migration::{self, MigrationPlan, RemoteStrategy, VerifyReport};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn github_account() -> CmdResult<Option<GitHubUser>> {
    github_cli::current_user().await
}

#[derive(Debug, Serialize)]
pub struct OwnerList {
    pub user: GitHubUser,
    pub owners: Vec<Owner>,
}

#[tauri::command]
pub async fn github_owners() -> CmdResult<OwnerList> {
    let (user, owners) = github_cli::list_github_owners().await?;
    Ok(OwnerList { user, owners })
}

#[tauri::command]
pub async fn github_repositories() -> CmdResult<Vec<GitHubRepository>> {
    github_cli::list_github_repositories().await
}

#[tauri::command]
pub async fn github_issues(
    repository: String,
    state_filter: String,
) -> CmdResult<Vec<GitHubIssue>> {
    github_cli::list_github_issues(&repository, &state_filter).await
}

#[tauri::command]
pub async fn github_pull_requests(
    repository: String,
    state_filter: String,
) -> CmdResult<Vec<GitHubPullRequest>> {
    github_cli::list_github_pull_requests(&repository, &state_filter).await
}

#[tauri::command]
pub async fn github_create_issue(
    repository: String,
    title: String,
    body: String,
) -> CmdResult<CreatedIssue> {
    github_cli::create_github_issue(&repository, &title, &body).await
}

#[tauri::command]
pub async fn github_create_pull_request(
    repository: String,
    title: String,
    head: String,
    base: String,
    body: String,
    draft: bool,
) -> CmdResult<CreatedPullRequest> {
    github_cli::create_github_pull_request(&repository, &title, &head, &base, &body, draft).await
}

#[tauri::command]
pub async fn github_create_repository(
    owner: String,
    owner_is_org: bool,
    name: String,
    private: bool,
    description: Option<String>,
) -> CmdResult<RepoResponse> {
    github_cli::create_github_repository(
        &owner,
        owner_is_org,
        &name,
        private,
        description.as_deref(),
    )
    .await
}

#[derive(Debug, Deserialize)]
pub struct MigrationTargetArgs {
    pub owner: String,
    pub repo_name: String,
    pub use_ssh: bool,
}

#[tauri::command]
pub async fn github_migration_plan(
    state: State<'_, AppContext>,
    repo: String,
    target: MigrationTargetArgs,
    strategy: RemoteStrategy,
    refs: Vec<String>,
) -> CmdResult<MigrationPlan> {
    let path = state.authorize(&repo)?;
    let url = migration::target_url(&migration::MigrationTarget {
        owner: target.owner,
        repo_name: target.repo_name,
        use_ssh: target.use_ssh,
    })?;
    // HTTPS GitHub targets use the per-process Keychain-backed askpass helper.
    migration::plan(
        &state.runner,
        &path,
        &url,
        &strategy,
        &refs,
        crate::github_oauth_service::git_askpass_env_for_url(&url).await?,
    )
    .await
}

#[derive(Debug, Deserialize)]
pub struct MigrationExecute {
    pub target: MigrationTargetArgs,
    pub strategy: RemoteStrategy,
    pub backup_previous: bool,
    pub refs: Vec<String>,
    pub op_id: String,
}

#[derive(Debug, Serialize)]
pub struct MigrationResult {
    pub remote: String,
    pub pushed: usize,
    pub verify: VerifyReport,
}

/// Runs remote configuration, a read-only migration plan, Git push and remote verification.
/// Git performs the transfer; HTTPS GitHub credentials are provided by a short-lived Keychain askpass helper.
#[tauri::command]
pub async fn github_migrate(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    request: MigrationExecute,
) -> CmdResult<MigrationResult> {
    let path: PathBuf = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let url = migration::target_url(&migration::MigrationTarget {
        owner: request.target.owner.clone(),
        repo_name: request.target.repo_name.clone(),
        use_ssh: request.target.use_ssh,
    })?;

    let env = crate::github_oauth_service::git_askpass_env_for_url(&url).await?;
    let remote = migration::configure_remote(
        &state.runner,
        &path,
        &request.strategy,
        &url,
        request.backup_previous,
    )
    .await?;
    let plan = migration::plan(
        &state.runner,
        &path,
        &url,
        &request.strategy,
        &request.refs,
        env.clone(),
    )
    .await?;
    let sink = |line: &str| events::progress(&app, &request.op_id, line);
    let pushed = migration::push_refs(
        &state.runner,
        &path,
        &remote,
        &plan,
        Some(request.op_id.clone()),
        Some(&sink),
        env.clone(),
    )
    .await?;
    let verify = migration::verify(&state.runner, &path, &plan, env).await?;
    events::repo_changed(&app, &repo);
    Ok(MigrationResult {
        remote,
        pushed,
        verify,
    })
}
