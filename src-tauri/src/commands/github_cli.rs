//! GitHub CLI commands for the GitHub Overview and Management workspace.

use super::CmdResult;
use crate::events;
use crate::github_auth;
use crate::state::AppContext;
use rama_core::github_cli::{
    self, AuthStatus, GhAccount, GhCliInfo, GhRepoInfo, GitHubWorkspaceState, RemoteUrlInfo,
};
use rama_core::runner::RunOptions;
use rama_core::{branches, remotes, sync};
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

    let scope_flag = match request.scope.as_str() {
        "global" => "--global",
        "local" => "--local",
        _ => {
            return Err(rama_core::CoreError::invalid(
                "Choose local or global Git configuration scope.",
            ))
        }
    };

    if let Some(name) = request.name {
        if name.trim().is_empty()
            || name.len() > 256
            || name
                .chars()
                .any(|character| matches!(character, '\0' | '\n' | '\r'))
        {
            return Err(rama_core::CoreError::invalid(
                "Enter a valid Git author name.",
            ));
        }
        state
            .runner
            .run(&path, &["config", scope_flag, "user.name", &name])
            .await?;
    }

    if let Some(email) = request.email {
        if email.trim().is_empty()
            || email.len() > 320
            || email
                .chars()
                .any(|character| matches!(character, '\0' | '\n' | '\r'))
        {
            return Err(rama_core::CoreError::invalid(
                "Enter a valid Git author email.",
            ));
        }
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
pub async fn git_check_repo(state: State<'_, AppContext>, repo: String) -> CmdResult<bool> {
    let path = state.authorize(&repo)?;
    let result = state.runner.run(&path, &["rev-parse", "--git-dir"]).await;
    Ok(result.is_ok())
}

/// Initialize a Git repository.
#[tauri::command]
pub async fn git_init(app: AppHandle, state: State<'_, AppContext>, repo: String) -> CmdResult<()> {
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
    if template.len() > 80
        || !template
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        return Err(rama_core::CoreError::invalid(
            "Choose a supported .gitignore template name.",
        ));
    }

    let gitignore_path = path.join(".gitignore");
    if gitignore_path.exists() {
        return Err(rama_core::CoreError::invalid(
            "A .gitignore file already exists. Review or merge it before replacing it.",
        ));
    }

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|error| {
            rama_core::CoreError::new(
                rama_core::ErrorKind::Network,
                "Could not initialize the template download client.",
            )
            .with_details(error.to_string())
        })?;
    let url =
        format!("https://raw.githubusercontent.com/github/gitignore/main/{template}.gitignore");
    let response = client.get(url).send().await.map_err(|_| {
        rama_core::CoreError::new(
            rama_core::ErrorKind::Network,
            "Could not download the .gitignore template.",
        )
    })?;
    if !response.status().is_success() {
        return Err(rama_core::CoreError::new(
            rama_core::ErrorKind::NotFound,
            format!("The .gitignore template '{template}' was not found."),
        ));
    }
    if response
        .content_length()
        .is_some_and(|size| size > 512 * 1024)
    {
        return Err(rama_core::CoreError::invalid(
            "The downloaded template exceeds the 512 KiB safety limit.",
        ));
    }
    let advertised_size = response.content_length().ok_or_else(|| {
        rama_core::CoreError::new(
            rama_core::ErrorKind::Network,
            "The template server did not provide a bounded content length.",
        )
    })?;
    if advertised_size > 512 * 1024 {
        return Err(rama_core::CoreError::invalid(
            "The downloaded template exceeds the 512 KiB safety limit.",
        ));
    }
    let bytes = response.bytes().await.map_err(|_| {
        rama_core::CoreError::new(
            rama_core::ErrorKind::Network,
            "Could not read the downloaded .gitignore template.",
        )
    })?;
    if bytes.len() > 512 * 1024 || bytes.len() as u64 != advertised_size {
        return Err(rama_core::CoreError::invalid(
            "The downloaded template did not match its advertised size limit.",
        ));
    }
    let content = String::from_utf8(bytes.to_vec()).map_err(|_| {
        rama_core::CoreError::invalid("The downloaded .gitignore template is not valid UTF-8.")
    })?;
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&gitignore_path)
        .and_then(|mut file| std::io::Write::write_all(&mut file, content.as_bytes()))
        .map_err(|error| {
            rama_core::CoreError::new(
                rama_core::ErrorKind::Io,
                "Could not create the .gitignore file without overwriting existing work.",
            )
            .with_details(error.to_string())
        })?;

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

    if name.trim().is_empty()
        || name.len() > 256
        || name
            .chars()
            .any(|character| matches!(character, '\0' | '\n' | '\r'))
        || description.len() > 32_768
        || description.contains('\0')
    {
        return Err(rama_core::CoreError::invalid(
            "Enter a valid project name and README description.",
        ));
    }
    let readme_path = path.join("README.md");
    let content = format!("# {}\n\n{}", name.trim(), description);
    std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&readme_path)
        .and_then(|mut file| std::io::Write::write_all(&mut file, content.as_bytes()))
        .map_err(|error| {
            rama_core::CoreError::new(
                rama_core::ErrorKind::Io,
                "Could not create README.md without overwriting existing work.",
            )
            .with_details(error.to_string())
        })?;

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

    remotes::validate_remote_name(&name)?;
    sync::validate_remote_url(&url)?;
    let existing = state
        .runner
        .run_with(
            &path,
            &["remote", "get-url", &name],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if existing.exit_code == 0 {
        state
            .runner
            .run(&path, &["remote", "set-url", &name, &url])
            .await?;
    } else {
        state
            .runner
            .run(&path, &["remote", "add", &name, &url])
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
    state.runner.run(&path, &["add", "--all", "--"]).await?;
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
    if message.trim().is_empty() || message.len() > 72_000 || message.contains('\0') {
        return Err(rama_core::CoreError::invalid(
            "Enter a non-empty Git commit message (maximum 72,000 bytes).",
        ));
    }
    let _guard = state.locks.acquire(&path).await;
    state.runner.run(&path, &["commit", "-m", &message]).await?;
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
    branches::reject_option_like(&branch, "branch or refspec")?;
    let remote_url = state
        .runner
        .run(&path, &["remote", "get-url", &remote])
        .await?;
    let env = github_auth::git_askpass_env_for_url(remote_url.stdout.trim())?;
    sync::push(
        &state.runner,
        &path,
        &remote,
        Some(&branch),
        false,
        None,
        None,
        env,
    )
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
    remotes::validate_remote_name(&remote)?;
    branches::reject_option_like(&branch, "branch")?;
    state
        .runner
        .run(
            &path,
            &[
                "branch",
                "--set-upstream-to",
                &format!("{}/{}", remote, branch),
            ],
        )
        .await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Open the selected, authorized repository directory in the native Terminal.
#[tauri::command]
pub async fn gh_open_terminal(state: State<'_, AppContext>, repo: String) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    github_cli::open_terminal(&path).await
}
