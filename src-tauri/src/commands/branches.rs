use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::branches::{self, BranchInfo};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_branches(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<BranchInfo>> {
    let path = state.authorize(&repo)?;
    branches::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn create_branch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
    start: Option<String>,
    checkout: bool,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    branches::create(&state.runner, &path, &name, start.as_deref(), checkout).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn checkout_branch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    target: String,
    is_remote: bool,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    branches::checkout(&state.runner, &path, &target, is_remote).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Deletes a branch. A backup ref is written first; the returned value is its name.
#[tauri::command]
pub async fn delete_branch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
    force: bool,
) -> CmdResult<String> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let backup = branches::delete(&state.runner, &path, &name, force).await?;
    events::repo_changed(&app, &repo);
    Ok(backup)
}

#[tauri::command]
pub async fn rename_branch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    old: String,
    new: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    branches::rename(&state.runner, &path, &old, &new).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn set_upstream(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    branch: String,
    upstream: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    branches::set_upstream(&state.runner, &path, &branch, &upstream).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn merge_branch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    source: String,
    target: Option<String>,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = branches::merge(&state.runner, &path, &source, target.as_deref()).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn abort_in_progress(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = rama_core::commits::abort_in_progress(&state.runner, &path).await;
    events::repo_changed(&app, &repo);
    result
}
