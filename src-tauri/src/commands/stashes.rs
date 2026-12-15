use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::stashes::{self, StashEntry};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_stashes(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<StashEntry>> {
    let path = state.authorize(&repo)?;
    stashes::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn save_stash(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    message: Option<String>,
    include_untracked: bool,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = stashes::save(&state.runner, &path, message.as_deref(), include_untracked).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn apply_stash(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    index: usize,
    pop: bool,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = if pop {
        stashes::pop(&state.runner, &path, index).await
    } else {
        stashes::apply(&state.runner, &path, index).await
    };
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn drop_stash(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    index: usize,
) -> CmdResult<String> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = stashes::drop(&state.runner, &path, index).await;
    events::repo_changed(&app, &repo);
    result
}
