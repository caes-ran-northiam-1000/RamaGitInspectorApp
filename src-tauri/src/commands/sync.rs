//! Network commands. Progress is streamed as `git-progress` events keyed by the
//! frontend-generated `op_id`, and `cancel_operation` stops a running one.

use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::remotes;
use rama_core::sync::{self, CloneOptions, PullStrategy};
use std::path::PathBuf;
use tauri::{AppHandle, State};

pub(super) async fn askpass_env_for_remote(
    state: &AppContext,
    repo: &std::path::Path,
    remote_name: Option<&str>,
) -> CmdResult<Vec<(String, String)>> {
    let configured = remotes::list(&state.runner, repo).await?;
    for remote in configured {
        if remote_name.is_some_and(|name| name != remote.name) {
            continue;
        }
        let env = crate::github_oauth_service::git_askpass_env_for_url(&remote.fetch_url).await?;
        if !env.is_empty() {
            return Ok(env);
        }
    }
    Ok(Vec::new())
}

pub(super) async fn askpass_env_for_push_remote(
    state: &AppContext,
    repo: &std::path::Path,
    remote_name: &str,
) -> CmdResult<Vec<(String, String)>> {
    let configured = remotes::list(&state.runner, repo).await?;
    let Some(remote) = configured
        .into_iter()
        .find(|remote| remote.name == remote_name)
    else {
        return Ok(Vec::new());
    };
    let url = remote.push_url.as_deref().unwrap_or(&remote.fetch_url);
    crate::github_oauth_service::git_askpass_env_for_url(url).await
}

pub(super) async fn askpass_env_for_upstream(
    state: &AppContext,
    repo: &std::path::Path,
) -> CmdResult<Vec<(String, String)>> {
    let upstream = state
        .runner
        .run_with(
            repo,
            &[
                "rev-parse",
                "--abbrev-ref",
                "--symbolic-full-name",
                "@{upstream}",
            ],
            rama_core::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let remote = upstream.stdout.trim().split_once('/').map(|(name, _)| name);
    askpass_env_for_remote(state, repo, remote).await
}

pub(super) async fn askpass_env_for_submodules(
    state: &AppContext,
    repo: &std::path::Path,
) -> CmdResult<Vec<(String, String)>> {
    let parent_env = askpass_env_for_remote(state, repo, None).await?;
    if !parent_env.is_empty() {
        return Ok(parent_env);
    }
    let urls = state
        .runner
        .run_with(
            repo,
            &["config", "-f", ".gitmodules", "--get-regexp", "url"],
            rama_core::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if urls.exit_code != 0 {
        return Ok(Vec::new());
    }
    for line in urls.stdout.lines() {
        let Some((_, url)) = line.split_once(char::is_whitespace) else {
            continue;
        };
        let env = crate::github_oauth_service::git_askpass_env_for_url(url.trim()).await?;
        if !env.is_empty() {
            return Ok(env);
        }
    }
    Ok(Vec::new())
}

fn progress_sink(app: &AppHandle, op_id: String) -> impl Fn(&str) + Send + Sync + '_ {
    move |line: &str| events::progress(app, &op_id, line)
}

/// Shared with other command modules that stream Git progress.
pub fn progress_sink_for(app: &AppHandle, op_id: String) -> impl Fn(&str) + Send + Sync + '_ {
    progress_sink(app, op_id)
}

#[tauri::command]
pub async fn fetch_remote(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: Option<String>,
    prune: bool,
    op_id: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let env = askpass_env_for_remote(&state, &path, remote.as_deref()).await?;
    let sink = progress_sink(&app, op_id.clone());
    let result = sync::fetch(
        &state.runner,
        &path,
        remote.as_deref(),
        prune,
        Some(op_id),
        Some(&sink),
        env,
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn pull_branch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    strategy: PullStrategy,
    op_id: String,
    remote: Option<String>,
    branch: Option<String>,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let env = if let Some(ref remote_name) = remote {
        askpass_env_for_remote(&state, &path, Some(remote_name)).await?
    } else {
        askpass_env_for_upstream(&state, &path).await?
    };
    let sink = progress_sink(&app, op_id.clone());
    let result = sync::pull(
        &state.runner,
        &path,
        sync::PullOptions {
            strategy,
            remote: remote.as_deref(),
            branch: branch.as_deref(),
            op_id: Some(op_id),
            progress: Some(&sink),
            env,
        },
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

/// Pushes without force. Force-with-lease is intentionally not exposed in this version.
#[tauri::command]
pub async fn push_branch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: String,
    refspec: Option<String>,
    set_upstream: bool,
    op_id: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let env = askpass_env_for_push_remote(&state, &path, &remote).await?;
    let sink = progress_sink(&app, op_id.clone());
    let result = sync::push(
        &state.runner,
        &path,
        &remote,
        refspec.as_deref(),
        set_upstream,
        Some(op_id),
        Some(&sink),
        env,
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

/// Clones into `parent/name`. The returned path is not opened automatically;
/// the frontend calls `open_repository` next, so the user sees the result first.
#[tauri::command]
pub async fn clone_repository(
    app: AppHandle,
    state: State<'_, AppContext>,
    url: String,
    parent: String,
    name: String,
    depth: Option<u32>,
    op_id: String,
) -> CmdResult<String> {
    let parent_path = PathBuf::from(&parent);
    let env = crate::github_oauth_service::git_askpass_env_for_url(&url).await?;
    let sink = progress_sink(&app, op_id.clone());
    let dest = sync::clone_repo(
        &state.runner,
        &url,
        &parent_path,
        &name,
        CloneOptions {
            depth,
            op_id: Some(op_id),
            progress: Some(&sink),
            env,
        },
    )
    .await?;
    Ok(dest.to_string_lossy().into_owned())
}
