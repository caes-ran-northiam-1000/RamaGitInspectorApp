//! GitHub CLI commands for the GitHub Overview and Management workspace.

use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::github_cli::{
    self, AuthStatus, GhAccount, GhCliInfo, GhRepoInfo, GitHubWorkspaceState,
    RemoteUrlInfo,
};
use serde::Deserialize;
use tauri::{AppHandle, State};

/// Request to set Git user configuration.
#[derive(Debug, Deserialize)]
#[allow(dead_code)]
pub struct SetGitConfigRequest {
    pub repo: String,
    pub name: Option<String>,
    pub email: Option<String>,
    pub scope: String, // "local" or "global"
}

/// Check GitHub CLI installation and version.
#[tauri::command]
pub async fn gh_cli_check() -> CmdResult<GhCliInfo> {
    github_cli::check_gh_cli().await
}

/// Get GitHub authentication status.
#[tauri::command]
pub async fn gh_auth_status() -> CmdResult<AuthStatus> {
    github_cli::get_auth_status().await
}

/// List all authenticated GitHub accounts.
#[tauri::command]
pub async fn gh_list_accounts() -> CmdResult<Vec<GhAccount>> {
    github_cli::list_accounts().await
}

/// Parse a remote URL to extract GitHub repository information.
#[tauri::command]
pub fn gh_parse_remote_url(url: String) -> CmdResult<Option<RemoteUrlInfo>> {
    Ok(github_cli::parse_remote_url(&url))
}

/// Get comprehensive GitHub workspace state.
#[tauri::command]
pub async fn gh_workspace_state(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<GitHubWorkspaceState> {
    let path = state.authorize(&repo)?;
    github_cli::get_workspace_state(&state.runner, &path).await
}

/// Get repository information using GitHub CLI.
#[tauri::command]
pub async fn gh_repo_info(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Option<GhRepoInfo>> {
    let path = state.authorize(&repo)?;
    github_cli::get_repo_info(&path).await
}

/// Set Git user configuration.
#[tauri::command]
pub async fn gh_set_git_config(
    app: AppHandle,
    state: State<'_, AppContext>,
    request: SetGitConfigRequest,
) -> CmdResult<()> {
    let path = state.authorize(&request.repo)?;
    let _guard = state.locks.acquire(&path).await;

    let scope_flag = if request.scope == "global" { "--global" } else { "--local" };

    if let Some(name) = request.name {
        state
            .runner
            .run(&path, &["config", scope_flag, "user.name", &name])
            .await?;
    }

    if let Some(email) = request.email {
        state
            .runner
            .run(&path, &["config", scope_flag, "user.email", &email])
            .await?;
    }

    events::repo_changed(&app, &request.repo);
    Ok(())
}

/// Check if a directory is a Git repository.
#[tauri::command]
pub async fn git_check_repo(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<bool> {
    let path = state.authorize(&repo)?;
    let result = state
        .runner
        .run(&path, &["rev-parse", "--git-dir"])
        .await;
    Ok(result.is_ok())
}

/// Initialize a Git repository.
#[tauri::command]
pub async fn git_init(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    state.runner.run(&path, &["init"]).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Create a .gitignore file from a template.
#[tauri::command]
pub async fn git_create_gitignore(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    template: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;

    if template.is_empty() {
        return Ok(());
    }

    // Fetch the .gitignore template from GitHub
    let url = format!(
        "https://raw.githubusercontent.com/github/gitignore/main/{}.gitignore",
        template
    );

    let response = reqwest::get(&url).await.map_err(|e| {
        rama_core::CoreError::new(
            rama_core::ErrorKind::Unknown,
            format!("Failed to fetch .gitignore template: {}", e),
        )
    })?;

    if !response.status().is_success() {
        return Err(rama_core::CoreError::new(
            rama_core::ErrorKind::Unknown,
            format!("Failed to fetch .gitignore template: HTTP {}", response.status()),
        ));
    }

    let content = response.text().await.map_err(|e| {
        rama_core::CoreError::new(
            rama_core::ErrorKind::Unknown,
            format!("Failed to read .gitignore template: {}", e),
        )
    })?;

    let gitignore_path = path.join(".gitignore");
    std::fs::write(&gitignore_path, content)?;

    events::repo_changed(&app, &repo);
    Ok(())
}

/// Create a README.md file.
#[tauri::command]
pub async fn git_create_readme(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
    description: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;

    let readme_path = path.join("README.md");
    let content = format!("# {}\n\n{}", name, description);
    std::fs::write(&readme_path, content)?;

    events::repo_changed(&app, &repo);
    Ok(())
}

/// Add a Git remote.
#[tauri::command]
pub async fn git_add_remote(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
    url: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;

    // Check if remote already exists
    let result = state
        .runner
        .run(&path, &["remote", "add", &name, &url])
        .await;

    if result.is_err() {
        // If it fails, try to set the URL instead
        state
            .runner
            .run(&path, &["remote", "set-url", &name, &url])
            .await?;
    }

    events::repo_changed(&app, &repo);
    Ok(())
}

/// Stage all changes.
#[tauri::command]
pub async fn git_stage_all(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    state.runner.run(&path, &["add", "."]).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Commit staged changes.
#[tauri::command]
pub async fn git_commit(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    message: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    state
        .runner
        .run(&path, &["commit", "-m", &message])
        .await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Push to a remote branch.
#[tauri::command]
pub async fn git_push(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: String,
    branch: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    state
        .runner
        .run(&path, &["push", &remote, &branch])
        .await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Get the current branch name.
#[tauri::command]
pub async fn git_get_current_branch(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<String> {
    let path = state.authorize(&repo)?;
    let result = state
        .runner
        .run(&path, &["rev-parse", "--abbrev-ref", "HEAD"])
        .await?;
    Ok(result.stdout.trim().to_string())
}

/// Set upstream tracking for a branch.
#[tauri::command]
pub async fn git_set_upstream(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: String,
    branch: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    state
        .runner
        .run(&path, &["branch", "--set-upstream-to", &format!("{}/{}", remote, branch)])
        .await?;
    events::repo_changed(&app, &repo);
    Ok(())
}


/// Open the selected, authorized repository directory in the native Terminal.
#[tauri::command]
pub async fn gh_open_terminal(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    github_cli::open_terminal(&path).await
}
