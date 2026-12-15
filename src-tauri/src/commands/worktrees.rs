use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::parse::worktree::WorktreeRecord;
use rama_core::worktrees;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_worktrees(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<WorktreeRecord>> {
    let path = state.authorize(&repo)?;
    worktrees::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn add_worktree(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    branch: Option<String>,
    new_branch: Option<String>,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = worktrees::add(
        &state.runner,
        &repo_path,
        &path,
        branch.as_deref(),
        new_branch.as_deref(),
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn remove_worktree(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = worktrees::remove(&state.runner, &repo_path, &path).await;
    events::repo_changed(&app, &repo);
    result
}
