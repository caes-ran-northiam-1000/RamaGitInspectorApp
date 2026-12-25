use super::CmdResult;
use crate::events;
use crate::state::AppContext;
use rama_core::parse::worktree::WorktreeRecord;
use rama_core::worktrees;
use tauri::{AppHandle, State};

#[tauri::command]
pub async fn list_worktrees(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<WorktreeRecord>> {
    let path = state.authorize(&repo)?;
    worktrees::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn add_worktree(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
    branch: Option<String>,
    new_branch: Option<String>,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = worktrees::add(
        &state.runner,
        &repo_path,
        &path,
        branch.as_deref(),
        new_branch.as_deref(),
    )
    .await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn remove_worktree(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    path: String,
) -> CmdResult<()> {
    let repo_path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&repo_path).await;
    let result = worktrees::remove(&state.runner, &repo_path, &path).await;
    events::repo_changed(&app, &repo);
    result
}

#[tauri::command]
pub async fn worktree_tasks_list(
    state: State<'_, AppContext>,
    repo: String,
) -> CmdResult<Vec<rama_core::tasks::WorktreeTask>> {
    let path = state.authorize(&repo)?;
    rama_core::tasks::list(&state.runner, &path).await
}

#[tauri::command]
pub async fn worktree_task_create(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    title: String,
    branch: String,
    worktree_path: String,
    issue_url: Option<String>,
    description: Option<String>,
    priority: String,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task = rama_core::tasks::create(
        &state.runner,
        &path,
        rama_core::tasks::WorktreeTaskCreateInput {
            title,
            branch,
            worktree_path,
            issue_url,
            description,
            priority,
        },
    )
    .await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_set_status(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    status: String,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task = rama_core::tasks::set_status(&state.runner, &path, &id, &status).await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_update_details(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    description: Option<String>,
    priority: String,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task = rama_core::tasks::update_details(
        &state.runner,
        &path,
        &id,
        description.as_deref(),
        &priority,
    )
    .await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_add_subtask(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    title: String,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task = rama_core::tasks::add_subtask(&state.runner, &path, &id, &title).await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_set_subtask_completed(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    subtask_id: String,
    completed: bool,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task =
        rama_core::tasks::set_subtask_completed(&state.runner, &path, &id, &subtask_id, completed)
            .await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_set_issue_url(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    issue_url: Option<String>,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task =
        rama_core::tasks::set_issue_url(&state.runner, &path, &id, issue_url.as_deref()).await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_add_attachment(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    source_path: String,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task = rama_core::tasks::add_attachment(&state.runner, &path, &id, &source_path).await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_remove_attachment(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    attachment_id: String,
) -> CmdResult<rama_core::tasks::WorktreeTask> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    let task =
        rama_core::tasks::remove_attachment(&state.runner, &path, &id, &attachment_id).await?;
    events::repo_changed(&app, &repo);
    Ok(task)
}

#[tauri::command]
pub async fn worktree_task_attachment_path(
    state: State<'_, AppContext>,
    repo: String,
    id: String,
    attachment_id: String,
) -> CmdResult<String> {
    let path = state.authorize(&repo)?;
    let attachment =
        rama_core::tasks::attachment_path(&state.runner, &path, &id, &attachment_id).await?;
    Ok(attachment.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn worktree_task_remove(
    app: AppHandle,
    state: State<'_, AppContext>,
    repo: String,
    id: String,
) -> CmdResult<()> {
    let path = state.authorize(&repo)?;
    let _guard = state.locks.acquire(&path).await;
    rama_core::tasks::remove(&state.runner, &path, &id).await?;
    events::repo_changed(&app, &repo);
    Ok(())
}
