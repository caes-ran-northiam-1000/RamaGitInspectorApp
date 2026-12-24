//! Conflict assistant, interactive rebase, force-with-lease, path-scoped stash,
//! submodules and LFS. Each handler authorizes the path, takes the repo lock for
//! writes, and emits `repo-changed` after mutations.

use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::conflicts::{self, ConflictSides};
use rama_core::lfs::{self, LfsStatus};
use rama_core::rebase::{self, TodoStep};
use rama_core::submodules::{self, SubmoduleEntry};
use rama_core::{stashes, sync};
use tauri::{AppHandle, State};

use super::sync::{
    askpass_env_for_push_remote, askpass_env_for_remote, askpass_env_for_submodules,
    askpass_env_for_upstream, progress_sink_for,
};

#[tauri::command]
pub async fn conflicts_list(state: State<'_, AppContext>, repo: String) -> CmdResult<Vec<String>> {
    let path = state.authorize(&repo)?;
    conflicts::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn conflict_sides(
    state: State<'_, AppContext>,
    repo: String,
    path: String,
) -> CmdResult<ConflictSides> {
    let repo_path = state.authorize(&repo)?;
    conflicts::sides(&state.runner, &repo_path, &path).await
}

#[tauri::command]
pub async fn conflict_mark_resolved(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    force: bool,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    conflicts::mark_resolved(&state.runner, &repo_path, &path, force).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn conflict_take_side(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    side: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    conflicts::take_side(&state.runner, &repo_path, &path, &side).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

/// Rewrites history. A backup ref of the current HEAD is created first, so the
/// whole rebase can be undone from the Recovery dialog. Returns the backup name.
#[tauri::command]
pub async fn rebase_interactive(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    base: String,
    steps: Vec<TodoStep>,
) -> CmdResult<String> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let head = state
        .runner
        .run(&repo_path, &["rev-parse", "--verify", "HEAD"])
        .await?;
    let backup = rama_core::safety::create_backup(
        &state.runner,
        &repo_path,
        "before-rebase",
        head.stdout.trim(),
    )
    .await?;
    let result = rebase::run_interactive(&state.runner, &repo_path, &base, &steps).await;
    events::repo_changed(&app, &repo);
    result.map(|_| backup)
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn push_force_with_lease(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: String,
    local_ref: String,
    remote_ref: String,
    expected_remote_oid: String,
    op_id: String,
) -> CmdResult<String> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let env = askpass_env_for_push_remote(&state, &repo_path, &remote).await?;
    let sink = progress_sink_for(&app, op_id.clone());
    let result = sync::push_force_with_lease(
        &state.runner,
        &repo_path,
        &remote,
        &local_ref,
        &remote_ref,
        &expected_remote_oid,
        Some(op_id),
        Some(&sink),
        env,
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn stash_paths(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    message: Option<String>,
    paths: Vec<String>,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = stashes::save_paths(&state.runner, &repo_path, message.as_deref(), &paths).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn stash_hunks(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    hunk_indices: Vec<usize>,
    message: Option<String>,
) -> CmdResult<String> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = stashes::save_hunks(
        &state.runner,
        &repo_path,
        &path,
        &hunk_indices,
        message.as_deref(),
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn submodules_list(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<SubmoduleEntry>> {
    let path = state.authorize(&repo)?;
    submodules::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn lfs_status(state: State<'_, AppContext>, repo: String) -> CmdResult<LfsStatus> {
    let path = state.authorize(&repo)?;
    lfs::status(&state.runner, &path).await
}

#[tauri::command]
pub async fn stage_lines(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    hunk_index: usize,
    line_indices: Vec<usize>,
    unstage: bool,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = rama_core::partial::stage_lines(
        &state.runner,
        &repo_path,
        &path,
        hunk_index,
        &line_indices,
        unstage,
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn stash_apply_paths(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    index: usize,
    paths: Vec<String>,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = stashes::apply_paths(&state.runner, &repo_path, index, &paths).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn operation_status(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<rama_core::operations::OperationStatus> {
    let path = state.authorize(&repo)?;
    rama_core::operations::status(&state.runner, &path).await
}

#[tauri::command]
pub async fn operation_continue(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = rama_core::operations::continue_operation(&state.runner, &path).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn operation_skip(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let result = rama_core::operations::skip_commit(&state.runner, &path).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn stash_files(
    state: State<'_, AppContext>,
    repo: String,
    index: usize,
) -> CmdResult<Vec<String>> {
    let path = state.authorize(&repo)?;
    stashes::files(&state.runner, &path, index).await
}

#[tauri::command]
pub async fn stage_hunk(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    hunk_index: usize,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = rama_core::partial::stage_hunk(&state.runner, &repo_path, &path, hunk_index).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn unstage_hunk(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    hunk_index: usize,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result =
        rama_core::partial::unstage_hunk(&state.runner, &repo_path, &path, hunk_index).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn stage_line(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    hunk_index: usize,
    line_index: usize,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result =
        rama_core::partial::stage_line(&state.runner, &repo_path, &path, hunk_index, line_index)
            .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn unstage_line(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    hunk_index: usize,
    line_index: usize,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result =
        rama_core::partial::unstage_line(&state.runner, &repo_path, &path, hunk_index, line_index)
            .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn discard_hunk(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    hunk_index: usize,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result =
        rama_core::partial::discard_hunk(&state.runner, &repo_path, &path, hunk_index).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn conflict_save_resolution(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    contents: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    conflicts::save_resolution(&state.runner, &repo_path, &path, &contents).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}

#[tauri::command]
pub async fn submodule_update(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: Option<String>,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let env = askpass_env_for_submodules(&state, &repo_path).await?;
    let result = submodules::update(&state.runner, &repo_path, path.as_deref(), env).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn lfs_install_local(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = lfs::install_local(&state.runner, &repo_path).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn lfs_track(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    pattern: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = lfs::track(&state.runner, &repo_path, &pattern).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn lfs_untrack(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    pattern: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = lfs::untrack(&state.runner, &repo_path, &pattern).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn lfs_pull(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: Option<String>,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let env = match remote.as_deref() {
        Some(name) => askpass_env_for_remote(&state, &repo_path, Some(name)).await?,
        None => askpass_env_for_upstream(&state, &repo_path).await?,
    };
    let result = lfs::pull(&state.runner, &repo_path, remote.as_deref(), env).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn lfs_push_all(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    remote: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let env = askpass_env_for_push_remote(&state, &repo_path, &remote).await?;
    let result = lfs::push_all(&state.runner, &repo_path, &remote, env).await;
    events::repo_changed(&app, &repo);
    result
}


