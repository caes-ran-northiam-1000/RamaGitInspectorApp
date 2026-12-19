use super::CmdResult;
use crate::state::AppContext;
use rama_core::files::{self, FilePreview};
use tauri::State;

#[tauri::command]
pub async fn list_repository_files(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<String>> {
    let path = state.authorize(&repo)?;
    files::list(&state.runner, &path).await
}

#[tauri::command]
pub fn read_repository_file(
    state: State<'_, AppContext>,
    repo: String,
    path: String,
) -> CmdResult<FilePreview> {
    let repo_path = state.authorize(&repo)?;
    files::preview(&repo_path, &path)
}
