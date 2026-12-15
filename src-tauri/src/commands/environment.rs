//! First-run Git check, the file watcher that drives live refresh, and diagnostics.

use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::version::{self, GitCheck};
use rama_core::watch::RepoWatcher;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn git_environment(state: State<'_, AppContext>) -> CmdResult<GitCheck> {
    let detected = version::detect(&state.runner).await;
    Ok(version::check_from(detected))
}

/// Starts (or restarts) watching an opened repository. External changes such as a
/// terminal `git commit` then refresh the UI without waiting for window focus.
#[tauri::command]
pub async fn watch_repository(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let handle = app.clone();
    let key = repo.clone();
    let watcher = RepoWatcher::start(&path, move || events::repo_changed(&handle, &key))?;
    let mut map = state.watchers.lock().unwrap_or_else(|e| e.into_inner());
    map.insert(path, watcher);
    Ok(())
}

#[tauri::command]
pub async fn unwatch_repository(state: State<'_, AppContext>, repo: String) -> CmdResult<()> {
    if let Ok(path) = state.authorize(&repo) {
        state
            .watchers
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .remove(&path);
    }
    Ok(())
}
