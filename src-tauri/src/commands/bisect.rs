use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn bisect_status(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<rama_core::bisect::BisectStatus> {
    let path = state.authorize(&repo)?;
    rama_core::bisect::status(&state.runner, &path).await
}

#[tauri::command]
pub async fn bisect_start(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    bad: String,
    good: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    rama_core::bisect::start(&state.runner, &path, &bad, &good).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn bisect_mark(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    result: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    rama_core::bisect::mark(&state.runner, &path, &result).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn bisect_reset(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    rama_core::bisect::reset(&state.runner, &path).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}
