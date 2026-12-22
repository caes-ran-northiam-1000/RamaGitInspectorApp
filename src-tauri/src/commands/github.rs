//! GitHub commands: device-flow sign-in, owner listing, repository creation, and migration.
//! The token is read from the OS keychain per call and is never returned to the frontend.

use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::github::models::DevicePoll;
use rama_core::github::{
    self, device_flow, DeviceCode, GitHubClient, GitHubUser, Owner, OwnerKind,
};
use rama_core::migration::{self, MigrationPlan, RemoteStrategy, VerifyReport};
use rama_core::{CoreError, ErrorKind};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use tauri::{AppHandle, State};

fn client_id(state: &AppContext) -> CmdResult<&str> {
    state.github_client_id.as_deref().ok_or_else(|| {
        CoreError::new(
            ErrorKind::NotAllowed,
            "GitHub sign-in is not configured in this build.",
        )
        .with_actions(["Set RAMA_GITHUB_CLIENT_ID to your GitHub App client ID and restart"])
    })
}

fn token(state: &AppContext) -> CmdResult<String> {
    state.token_store.get()?.ok_or_else(|| {
        CoreError::new(
            ErrorKind::Authentication,
            "You are not signed in to GitHub.",
        )
        .with_actions(["Sign in to GitHub"])
    })
}

#[derive(Debug, Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum SignInStatus {
    Pending,
    SlowDown { interval: u64 },
    Expired,
    Denied,
    SignedIn { user: GitHubUser },
}

#[tauri::command]
pub async fn github_sign_in_start(state: State<'_, AppContext>) -> CmdResult<DeviceCode> {
    device_flow::start(client_id(&state)?).await
}

/// Polls once. The frontend calls this at the interval returned by `github_sign_in_start`.
#[tauri::command]
pub async fn github_sign_in_poll(
    state: State<'_, AppContext>,
    device_code: String,
) -> CmdResult<SignInStatus> {
    let client = client_id(&state)?;
    match device_flow::poll(client, &device_code).await? {
        DevicePoll::Pending => Ok(SignInStatus::Pending),
        DevicePoll::SlowDown { interval } => Ok(SignInStatus::SlowDown { interval }),
        DevicePoll::Expired => Ok(SignInStatus::Expired),
        DevicePoll::Denied => Ok(SignInStatus::Denied),
        DevicePoll::Token(t) => {
            state.token_store.set(&t)?;
            let user: GitHubUser = GitHubClient::new(&t)?.get("/user").await?;
            Ok(SignInStatus::SignedIn { user })
        }
    }
}

#[tauri::command]
pub async fn github_account(state: State<'_, AppContext>) -> CmdResult<Option<GitHubUser>> {
    let Some(t) = state.token_store.get()? else {
        return Ok(None);
    };
    let user: GitHubUser = GitHubClient::new(t)?.get("/user").await?;
    Ok(Some(user))
}

#[tauri::command]
pub fn github_sign_out(state: State<'_, AppContext>) -> CmdResult<()> {
    state.token_store.clear()
}

#[derive(Debug, Serialize)]
pub struct OwnerList {
    pub user: GitHubUser,
    pub owners: Vec<Owner>,
}

#[tauri::command]
pub async fn github_owners(state: State<'_, AppContext>) -> CmdResult<OwnerList> {
    let client = GitHubClient::new(token(&state)?)?;
    let (user, owners) = github::repos::list_owners(&client).await?;
    Ok(OwnerList { user, owners })
}

#[tauri::command]
pub async fn github_create_repository(
    state: State<'_, AppContext>,
    owner: String,
    owner_is_org: bool,
    name: String,
    private: bool,
    description: Option<String>,
) -> CmdResult<github::RepoResponse> {
    let client = GitHubClient::new(token(&state)?)?;
    let owner = Owner {
        login: owner,
        kind: if owner_is_org {
            OwnerKind::Organization
        } else {
            OwnerKind::User
        },
    };
    github::repos::create(&client, &owner, &name, private, description.as_deref()).await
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
    let t = token(&state).ok();
    migration::plan(&state.runner, &path, &url, &strategy, &refs, t.as_deref()).await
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

/// Runs configure, plan, push, and verify. Assumes the destination repository already exists (empty).
#[tauri::command]
pub async fn github_migrate(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    request: MigrationExecute,
) -> CmdResult<MigrationResult> {
    let path: PathBuf = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let t = token(&state)?;
    let url = migration::target_url(&migration::MigrationTarget {
        owner: request.target.owner.clone(),
        repo_name: request.target.repo_name.clone(),
        use_ssh: request.target.use_ssh,
    })?;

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
        Some(&t),
    )
    .await?;
    let sink = |line: &str| events::progress(&app, &request.op_id, line);
    let pushed = migration::push_refs(
        &state.runner,
        &path,
        &remote,
        &plan,
        Some(&t),
        Some(request.op_id.clone()),
        Some(&sink),
    )
    .await?;
    let verify = migration::verify(&state.runner, &path, &plan, Some(&t)).await?;
    events::repo_changed(&app, &repo);
    Ok(MigrationResult {
        remote,
        pushed,
        verify,
    })
}

#[tauri::command]
pub async fn github_repositories(
    state: State<'_, AppContext>,
) -> CmdResult<Vec<github::collaboration::GitHubRepository>> {
    let client = GitHubClient::new(token(&state)?)?;
    github::collaboration::repositories(&client).await
}

#[tauri::command]
pub async fn github_issues(
    state: State<'_, AppContext>,
    repository: String,
    state_filter: String,
) -> CmdResult<Vec<github::collaboration::GitHubIssue>> {
    let client = GitHubClient::new(token(&state)?)?;
    github::collaboration::issues(&client, &repository, &state_filter).await
}

#[tauri::command]
pub async fn github_pull_requests(
    state: State<'_, AppContext>,
    repository: String,
    state_filter: String,
) -> CmdResult<Vec<github::collaboration::GitHubPullRequest>> {
    let client = GitHubClient::new(token(&state)?)?;
    github::collaboration::pull_requests(&client, &repository, &state_filter).await
}

#[tauri::command]
pub async fn github_create_issue(
    state: State<'_, AppContext>,
    repository: String,
    title: String,
    body: String,
) -> CmdResult<github::collaboration::CreatedIssue> {
    let client = GitHubClient::new(token(&state)?)?;
    github::collaboration::create_issue(&client, &repository, &title, &body).await
}

#[tauri::command]
pub async fn github_create_pull_request(
    state: State<'_, AppContext>,
    repository: String,
    title: String,
    head: String,
    base: String,
    body: String,
    draft: bool,
) -> CmdResult<github::collaboration::CreatedPullRequest> {
    let client = GitHubClient::new(token(&state)?)?;
    github::collaboration::create_pull_request(
        &client,
        &repository,
        &title,
        &head,
        &base,
        &body,
        draft,
    )
    .await
}
