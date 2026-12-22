use super::CmdResult;
use crate::state::AppContext;
use rama_core::health::RepositoryHealth;
use tauri::State;

#[tauri::command]
pub async fn repository_health(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<RepositoryHealth> {
    let path = state.authorize(&repo)?;
    rama_core::health::inspect(&state.runner, &path).await
}
