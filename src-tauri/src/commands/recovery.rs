use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::journal::now_unix;
use rama_core::safety::{self, BackupRef, RecoveryPatch};
use rama_core::CoreError;
use std::path::PathBuf;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_backups(state: State<'_, AppContext>, repo: String) -> CmdResult<Vec<BackupRef>> {
    let path = state.authorize(&repo)?;
    safety::list_backups(&state.runner, &path).await
}

#[tauri::command]
pub async fn restore_backup(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    ref_name: String,
    new_branch: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = safety::restore_backup(&state.runner, &path, &ref_name, &new_branch).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn delete_backup(
    state: State<'_, AppContext>,
    repo: String,
    ref_name: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    safety::delete_backup(&state.runner, &path, &ref_name).await
}

/// Prunes backups and recovery patches older than `max_age_days`.
#[tauri::command]
pub async fn prune_recovery(
    state: State<'_, AppContext>,
    repo: String,
    max_age_days: u64,
) -> CmdResult<usize> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let backups = safety::prune_backups(&state.runner, &path, max_age_days, now_unix()).await?;
    let patches = safety::prune_recovery_patches(&state.recovery_dir(), max_age_days, now_unix())?;
    Ok(backups + patches)
}

#[tauri::command]
pub fn list_recovery_patches(state: State<'_, AppContext>) -> CmdResult<Vec<RecoveryPatch>> {
    safety::list_recovery_patches(&state.recovery_dir())
}

/// Applies a saved recovery patch to the working tree. Only files inside the app's recovery folder are accepted.
#[tauri::command]
pub async fn apply_recovery_patch(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    patch_path: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let patch = PathBuf::from(&patch_path);
    let canonical = std::fs::canonicalize(&patch).map_err(|_| {
        CoreError::new(
            rama_core::ErrorKind::NotFound,
            "That recovery patch no longer exists.",
        )
    })?;
    if !canonical.starts_with(std::fs::canonicalize(state.recovery_dir()).unwrap_or_default()) {
        return Err(CoreError::not_allowed(
            "Only patches saved by the app can be applied from here.",
        ));
    }
    let _guard = state.locks.acquire(&path).await;
    let text = std::fs::read_to_string(&canonical)?;
    state
        .runner
        .run_with(
            &path,
            &["apply", "--recount", "--whitespace=nowarn", "-"],
            rama_core::runner::RunOptions {
                stdin: Some(text.into_bytes()),
                ..Default::default()
            },
        )
        .await?;
    events::repo_changed(&app, &repo);
    Ok(())
}
