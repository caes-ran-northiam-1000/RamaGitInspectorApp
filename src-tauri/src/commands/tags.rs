use super::sync::{askpass_env_for_push_remote, askpass_env_for_remote};
use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::tags::{self, TagInfo};
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_tags(state: State<'_, AppContext>, repo: String) -> CmdResult<Vec<TagInfo>> {
    let path = state.authorize(&repo)?;
    tags::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn create_tag(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
    target: Option<String>,
    message: Option<String>,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = tags::create(
        &state.runner,
        &path,
        &name,
        target.as_deref(),
        message.as_deref(),
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn delete_tag(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    name: String,
) -> CmdResult<String> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = tags::delete(&state.runner, &path, &name).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn push_tag(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: String,
    name: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let env = askpass_env_for_push_remote(&state, &path, &remote).await?;
    let result = tags::push(&state.runner, &path, &remote, &name, env).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn delete_remote_tag(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: String,
    name: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let env = askpass_env_for_push_remote(&state, &path, &remote).await?;
    let result = tags::delete_remote(&state.runner, &path, &remote, &name, env).await;
    events::repo_changed(&app, &repo);
    result
}
