use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::commits;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn create_commit(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    message: String,
    amend: bool,
) -> CmdResult<String> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = commits::create(&state.runner, &path, &message, amend).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn revert_commit(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    rev: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = commits::revert(&state.runner, &path, &rev).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn cherry_pick_commit(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    rev: String,
) -> CmdResult<()> {
    cherry_pick_commits(app, state, repo, vec![rev]).await
}

#[tauri::command]
pub async fn cherry_pick_commits(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    revisions: Vec<String>,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = commits::cherry_pick_many(&state.runner, &path, &revisions).await;
    events::repo_changed(&app, &repo);
    result
}
