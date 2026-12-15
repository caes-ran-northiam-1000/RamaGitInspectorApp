use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::diff::FileDiff;
use rama_core::status::StatusSnapshot;
use rama_core::{partial, safety, status, CoreError};
use serde::Deserialize;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn get_status(state: State<'_, AppContext>, repo: String) -> CmdResult<StatusSnapshot> {
    let path = state.authorize(&repo)?;
    status::snapshot(&state.runner, &path).await
}

#[tauri::command]
pub async fn diff_file(
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    staged: bool,
) -> CmdResult<Vec<FileDiff>> {
    let repo_path = state.authorize(&repo)?;
    partial::diff_path(&state.runner, &repo_path, &path, staged).await
}

#[tauri::command]
pub async fn stage_paths(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    paths: Vec<String>,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let mut args: Vec<&str> = vec!["add", "--"];
    args.extend(paths.iter().map(String::as_str));
    if paths.is_empty() {
        return Err(CoreError::invalid("Select at least one file."));
    }
    state.runner.run(&path, &args).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn unstage_paths(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    paths: Vec<String>,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    if paths.is_empty() {
        return Err(CoreError::invalid("Select at least one file."));
    }
    let has_head = state
        .runner
        .run_with(
            &path,
            &["rev-parse", "--verify", "-q", "HEAD"],
            rama_core::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?
        .exit_code
        == 0;
    let mut args: Vec<&str> = if has_head {
        vec!["restore", "--staged", "--"]
    } else {
        vec!["rm", "--cached", "-r", "--quiet", "--"]
    };
    args.extend(paths.iter().map(String::as_str));
    state.runner.run(&path, &args).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[derive(Debug, Deserialize)]
pub struct HunkSelection {
    pub path: String,
    pub hunks: Vec<usize>,
    /// True to remove the selected hunks from the index.
    pub unstage: bool,
}

#[tauri::command]
pub async fn stage_hunks(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    selection: HunkSelection,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    partial::stage_hunks(
        &state.runner,
        &path,
        &selection.path,
        &selection.hunks,
        selection.unstage,
    )
    .await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Discards working-tree changes to one file. The change is first saved as a
/// recovery patch, so the discard can be undone by applying that patch.
/// Returns the recovery patch path.
#[tauri::command]
pub async fn discard_file(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
) -> CmdResult<String> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let diffs = partial::diff_path(&state.runner, &repo_path, &path, false).await?;
    let patch: String = diffs
        .iter()
        .map(|d| {
            format!(
                "{}{}",
                d.header,
                d.hunks.iter().map(|h| h.raw.as_str()).collect::<String>()
            )
        })
        .collect();
    let repo_name = repo_path
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let saved = safety::save_recovery_patch(&state.recovery_dir(), &repo_name, "discard", &patch)?;
    state
        .runner
        .run(&repo_path, &["restore", "--worktree", "--", path.as_str()])
        .await?;
    events::repo_changed(&app, &repo);
    Ok(saved.to_string_lossy().into_owned())
}
