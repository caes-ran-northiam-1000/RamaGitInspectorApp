use super::CmdResult;
use crate::state::AppContext;
use rama_core::diff::FileDiff;
use rama_core::history::{self, CommitDetail, LogOptions};
use rama_core::parse::log::CommitSummary;
use tauri::State;

#[tauri::command]
pub async fn commit_log(
    state: State<'_, AppContext>,
    repo: String,
    limit: usize,
    skip: usize,
    rev: Option<String>,
    path: Option<String>,
    signatures: bool,
) -> CmdResult<Vec<CommitSummary>> {
    let repo_path = state.authorize(&repo)?;
    let opts = LogOptions {
        limit: limit.clamp(1, 500),
        skip,
        rev,
        path,
        signatures,
    };
    history::log(&state.runner, &repo_path, &opts).await
}

#[tauri::command]
pub async fn commit_detail(
    state: State<'_, AppContext>,
    repo: String,
    rev: String,
) -> CmdResult<CommitDetail> {
    let repo_path = state.authorize(&repo)?;
    history::commit_detail(&state.runner, &repo_path, &rev).await
}

#[tauri::command]
pub async fn commit_patch(
    state: State<'_, AppContext>,
    repo: String,
    rev: String,
    path: Option<String>,
) -> CmdResult<Vec<FileDiff>> {
    let repo_path = state.authorize(&repo)?;
    history::commit_patch(&state.runner, &repo_path, &rev, path.as_deref()).await
}
