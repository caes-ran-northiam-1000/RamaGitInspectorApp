use super::CmdResult;
use crate::state::AppContext;
use rama_core::diff::FileDiff;
use rama_core::history::{self, BlameLine, CommitDetail, CompareResult, LogOptions};
use rama_core::parse::log::CommitSummary;
use tauri::State;

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn commit_log(
    state: State<'_, AppContext>,
    repo: String,
    limit: usize,
    skip: usize,
    rev: Option<String>,
    path: Option<String>,
    signatures: bool,
    grep: Option<String>,
    author: Option<String>,
    since: Option<String>,
    until: Option<String>,
    pickaxe: Option<String>,
) -> CmdResult<Vec<CommitSummary>> {
    let repo_path = state.authorize(&repo)?;
    let opts = LogOptions {
        limit: limit.clamp(1, 500),
        skip,
        rev,
        path,
        signatures,
        grep,
        author,
        since,
        until,
        pickaxe,
        follow: false,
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

#[tauri::command]
pub async fn file_history(
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    limit: usize,
    skip: usize,
) -> CmdResult<Vec<CommitSummary>> {
    let repo_path = state.authorize(&repo)?;
    history::file_history(&state.runner, &repo_path, &path, limit.clamp(1, 500), skip).await
}

#[tauri::command]
pub async fn file_blame(
    state: State<'_, AppContext>,
    repo: String,
    path: String,
) -> CmdResult<Vec<BlameLine>> {
    let repo_path = state.authorize(&repo)?;
    history::file_blame(&state.runner, &repo_path, &path).await
}

#[tauri::command]
pub async fn compare_refs(
    state: State<'_, AppContext>,
    repo: String,
    left: String,
    right: String,
) -> CmdResult<CompareResult> {
    let repo_path = state.authorize(&repo)?;
    history::compare_refs(&state.runner, &repo_path, &left, &right).await
}
