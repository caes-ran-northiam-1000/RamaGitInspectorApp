//! Network commands. Progress is streamed as `git-progress` events keyed by the
//! frontend-generated `op_id`, and `cancel_operation` stops a running one.

use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::sync::{self, PullStrategy};
use std::path::PathBuf;
use tauri::{AppHandle, State};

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
    let sink = progress_sink(&app, op_id.clone());
    let result = sync::fetch(
        &state.runner,
        &path,
        remote.as_deref(),
        prune,
        Some(op_id),
        Some(&sink),
        vec![],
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
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let sink = progress_sink(&app, op_id.clone());
    let result = sync::pull(
        &state.runner,
        &path,
        strategy,
        Some(op_id),
        Some(&sink),
        vec![],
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
    let sink = progress_sink(&app, op_id.clone());
    let result = sync::push(
        &state.runner,
        &path,
        &remote,
        refspec.as_deref(),
        set_upstream,
        Some(op_id),
        Some(&sink),
        vec![],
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
    let sink = progress_sink(&app, op_id.clone());
    let dest = sync::clone_repo(
        &state.runner,
        &url,
        &parent_path,
        &name,
        depth,
        Some(op_id),
        Some(&sink),
    )
    .await?;
    Ok(dest.to_string_lossy().into_owned())
}
