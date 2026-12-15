use super::CmdResult;
use crate::state::AppContext;
use rama_core::journal::now_unix;
use rama_core::parse::config::ConfigEntry;
use rama_core::recent::RecentItem;
use rama_core::{config, repository, CoreError, ErrorKind};
use std::path::PathBuf;
use tauri::State;

fn recent_lock(
    state: &AppContext,
) -> CmdResult<std::sync::MutexGuard<'_, rama_core::recent::RecentStore>> {
    state
        .recent
        .lock()
        .map_err(|_| CoreError::new(ErrorKind::Unknown, "The recent list is unavailable."))
}

#[tauri::command]
pub async fn open_repository(
    state: State<'_, AppContext>,
    path: String,
) -> CmdResult<repository::RepoInfo> {
    let info = repository::open(&state.runner, &PathBuf::from(&path)).await?;
    state.allow(&PathBuf::from(&info.path));
    let _ = recent_lock(&state)?.touch(&info.path, &info.name, now_unix());
    Ok(info)
}

#[tauri::command]
pub async fn init_repository(
    state: State<'_, AppContext>,
    path: String,
    default_branch: Option<String>,
) -> CmdResult<repository::RepoInfo> {
    let info = repository::init(
        &state.runner,
        &PathBuf::from(&path),
        default_branch.as_deref(),
    )
    .await?;
    state.allow(&PathBuf::from(&info.path));
    let _ = recent_lock(&state)?.touch(&info.path, &info.name, now_unix());
    Ok(info)
}

/// Key settings only (identity, signing, line endings, hooks path, and so on), each with its source.
#[tauri::command]
pub async fn effective_config(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<ConfigEntry>> {
    let path = state.authorize(&repo)?;
    let info = repository::open(&state.runner, &path).await?;
    let all = config::effective(&state.runner, &path, &info.git_dir).await?;
    Ok(config::key_settings(&all))
}

#[tauri::command]
pub fn recent_repositories(state: State<'_, AppContext>) -> CmdResult<Vec<RecentItem>> {
    Ok(recent_lock(&state)?.list().to_vec())
}

#[tauri::command]
pub fn set_recent_pinned(
    state: State<'_, AppContext>,
    path: String,
    pinned: bool,
) -> CmdResult<()> {
    recent_lock(&state)?.set_pinned(&path, pinned)
}

#[tauri::command]
pub fn remove_recent(state: State<'_, AppContext>, path: String) -> CmdResult<()> {
    recent_lock(&state)?.remove(&path)
}

/// Requests cancellation of a running network operation by its frontend-generated id.
#[tauri::command]
pub fn cancel_operation(state: State<'_, AppContext>, op_id: String) -> bool {
    state.runner.cancel(&op_id)
}
