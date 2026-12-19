use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::remotes::{self, RemoteInfo};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_remotes(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<RemoteInfo>> {
    let path = state.authorize(&repo)?;
    remotes::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn add_remote(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
    url: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = remotes::add(&state.runner, &path, &name, &url).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn set_remote_url(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
    url: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = remotes::set_url(&state.runner, &path, &name, &url).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn rename_remote(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    old: String,
    new: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = remotes::rename(&state.runner, &path, &old, &new).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn remove_remote(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = remotes::remove(&state.runner, &path, &name).await;
    events::repo_changed(&app, &repo);
    result
}


#[tauri::command]
pub async fn prune_remote(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = remotes::prune(&state.runner, &path, &name).await;
    events::repo_changed(&app, &repo);
    result
}
