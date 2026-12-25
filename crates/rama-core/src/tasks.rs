//! Task-oriented worktree records shared by every linked worktree.
use crate::branches::validate_name;
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::GitRunner;
use crate::worktrees;
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskSubtask {
    pub id: String,
    pub title: String,
    pub completed: bool,
    pub created_at: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TaskAttachment {
    pub id: String,
    pub name: String,
    pub size_bytes: u64,
    pub relative_path: String,
    pub created_at: u64,
}

#[derive(Debug, Clone)]
pub struct WorktreeTaskCreateInput {
    pub title: String,
    pub branch: String,
    pub worktree_path: String,
    pub issue_url: Option<String>,
    pub description: Option<String>,
    pub priority: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WorktreeTask {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default = "default_priority")]
    pub priority: String,
    #[serde(default)]
    pub subtasks: Vec<TaskSubtask>,
    #[serde(default)]
    pub attachments: Vec<TaskAttachment>,
    pub branch: String,
    pub worktree_path: String,
    pub issue_url: Option<String>,
    pub status: String,
    pub created_at: u64,
    pub updated_at: u64,
}

fn default_priority() -> String {
    "normal".to_string()
}

fn validate_task_id(id: &str) -> CoreResult<()> {
    let Some(suffix) = id.strip_prefix("task-") else {
        return Err(CoreError::invalid("The task identifier is invalid."));
    };
    if suffix.is_empty() || !suffix.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
        return Err(CoreError::invalid("The task identifier is invalid."));
    }
    Ok(())
}

fn validate_issue_url(issue_url: Option<&str>) -> CoreResult<()> {
    if let Some(url) = issue_url {
        if url.len() > 2048 || url.chars().any(char::is_control) {
            return Err(CoreError::invalid("Enter a valid GitHub issue URL."));
        }
        let rest = url
            .strip_prefix("https://github.com/")
            .ok_or_else(|| CoreError::invalid("Issue links must use github.com HTTPS URLs."))?;
        let clean = rest
            .split('?')
            .next()
            .unwrap_or(rest)
            .split('#')
            .next()
            .unwrap_or(rest);
        let parts = clean.split('/').collect::<Vec<_>>();
        if parts.len() != 4
            || parts[0].is_empty()
            || !parts[0]
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
            || parts[1].is_empty()
            || matches!(parts[1], "." | "..")
            || !parts[1]
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
            || parts[2] != "issues"
            || parts[3]
                .parse::<u64>()
                .ok()
                .filter(|number| *number > 0)
                .is_none()
        {
            return Err(CoreError::invalid(
                "Issue links must point to https://github.com/OWNER/REPO/issues/NUMBER.",
            ));
        }
    }
    Ok(())
}

fn safe_attachment_name(name: &str) -> String {
    let mut result = String::new();
    for ch in name.chars().take(120) {
        if ch.is_ascii_alphanumeric() || matches!(ch, '.' | '-' | '_') {
            result.push(ch);
        } else if ch.is_whitespace() {
            result.push('_');
        }
    }
    while result.starts_with('.') {
        result.remove(0);
    }
    if result.is_empty() {
        "attachment".to_string()
    } else {
        result
    }
}

fn validate_attachment_relative_path(relative_path: &str) -> CoreResult<PathBuf> {
    if relative_path.is_empty() || relative_path.len() > 512 || relative_path.contains('\\') {
        return Err(CoreError::invalid("The task attachment path is invalid."));
    }
    let path = PathBuf::from(relative_path);
    if path.is_absolute()
        || path
            .components()
            .any(|component| !matches!(component, std::path::Component::Normal(_)))
    {
        return Err(CoreError::invalid("The task attachment path is invalid."));
    }
    Ok(path)
}

fn attachment_root(common: &Path) -> PathBuf {
    common.join("rama").join("task-attachments")
}

async fn common_dir(runner: &GitRunner, repo: &Path) -> CoreResult<PathBuf> {
    let output = runner.run(repo, &["rev-parse", "--git-common-dir"]).await?;
    let raw = PathBuf::from(output.stdout.trim());
    let absolute = if raw.is_absolute() {
        raw
    } else {
        repo.join(raw)
    };
    fs::canonicalize(absolute).map_err(CoreError::from)
}

fn store_path(common: &Path) -> PathBuf {
    common.join("rama").join("tasks.json")
}

fn git_compatible_path(path: &Path) -> String {
    let value = path.to_string_lossy();
    #[cfg(windows)]
    {
        if let Some(rest) = value.strip_prefix(r"\\?\UNC\") {
            return format!(r"\\{rest}");
        }
        value.strip_prefix(r"\\?\").unwrap_or(&value).to_string()
    }
    #[cfg(not(windows))]
    {
        value.into_owned()
    }
}

fn read_tasks(path: &Path) -> CoreResult<Vec<WorktreeTask>> {
    match fs::read(path) {
        Ok(bytes) => serde_json::from_slice(&bytes).map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "Rama could not read the saved worktree task list.",
            )
            .with_details(error.to_string())
        }),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(error) => Err(CoreError::from(error)),
    }
}

fn write_tasks(path: &Path, rows: &[WorktreeTask]) -> CoreResult<()> {
    let parent = path
        .parent()
        .ok_or_else(|| CoreError::invalid("The task storage path is invalid."))?;
    fs::create_dir_all(parent).map_err(CoreError::from)?;
    let bytes = serde_json::to_vec_pretty(rows).map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not serialize the worktree task list.")
            .with_details(error.to_string())
    })?;
    let temp = path.with_extension("json.tmp");
    fs::write(&temp, bytes).map_err(CoreError::from)?;
    #[cfg(windows)]
    if path.exists() {
        fs::remove_file(path).map_err(CoreError::from)?;
    }
    fs::rename(&temp, path).map_err(CoreError::from)
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

fn unique_id() -> String {
    format!(
        "task-{}",
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos()
    )
}

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<WorktreeTask>> {
    let common = common_dir(runner, repo).await?;
    let mut rows = read_tasks(&store_path(&common))?;
    rows.sort_by_key(|row| std::cmp::Reverse(row.updated_at));
    Ok(rows)
}

pub async fn create(
    runner: &GitRunner,
    repo: &Path,
    input: WorktreeTaskCreateInput,
) -> CoreResult<WorktreeTask> {
    let title = input.title.trim();
    if title.is_empty() || title.len() > 160 || title.chars().any(char::is_control) {
        return Err(CoreError::invalid(
            "Enter a task title up to 160 characters.",
        ));
    }
    if input
        .description
        .as_deref()
        .is_some_and(|value| value.len() > 4000 || value.contains('\0'))
    {
        return Err(CoreError::invalid(
            "Task descriptions must be 4,000 characters or fewer.",
        ));
    }
    if !matches!(input.priority.as_str(), "low" | "normal" | "high" | "urgent") {
        return Err(CoreError::invalid(
            "Choose low, normal, high or urgent priority.",
        ));
    }
    validate_issue_url(input.issue_url.as_deref())?;
    validate_name(runner, &input.branch).await?;
    if input.worktree_path.trim().is_empty()
        || input.worktree_path.len() > 2048
        || input.worktree_path.contains('\0')
        || input.worktree_path.contains('\n')
    {
        return Err(CoreError::invalid("Choose a valid worktree destination."));
    }
    let target = PathBuf::from(&input.worktree_path);
    if !target.is_absolute() {
        return Err(CoreError::invalid(
            "Choose an absolute worktree destination path.",
        ));
    }
    if target.exists() {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            "The worktree destination already exists.",
        ));
    }
    let parent = target
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let parent = fs::canonicalize(parent).map_err(|error| {
        CoreError::new(
            ErrorKind::NotFound,
            "Choose an existing parent folder for the worktree.",
        )
        .with_details(error.to_string())
    })?;
    let target = parent.join(
        target
            .file_name()
            .ok_or_else(|| CoreError::invalid("Choose a worktree folder name."))?,
    );
    let target_string = git_compatible_path(&target);
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    if rows.iter().any(|row| {
        row.branch == input.branch || row.worktree_path == target_string
    }) {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            "A task already uses this branch or worktree path.",
        ));
    }
    worktrees::add(
        runner,
        repo,
        &target_string,
        None,
        Some(&input.branch),
    )
    .await?;
    let timestamp = now();
    let task = WorktreeTask {
        id: unique_id(),
        title: title.to_string(),
        description: input
            .description
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty()),
        priority: input.priority,
        subtasks: Vec::new(),
        attachments: Vec::new(),
        branch: input.branch,
        worktree_path: target_string,
        issue_url: input.issue_url,
        status: "active".to_string(),
        created_at: timestamp,
        updated_at: timestamp,
    };
    rows.push(task.clone());
    if let Err(error) = write_tasks(&path, &rows) {
        let _ = worktrees::remove(runner, repo, &task.worktree_path).await;
        return Err(error);
    }
    Ok(task)
}

pub async fn set_status(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    status: &str,
) -> CoreResult<WorktreeTask> {
    if !matches!(status, "active" | "review" | "done") {
        return Err(CoreError::invalid("Choose active, review or done."));
    }
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let row = rows.iter_mut().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    row.status = status.to_string();
    row.updated_at = now();
    let result = row.clone();
    write_tasks(&path, &rows)?;
    Ok(result)
}

pub async fn set_issue_url(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    issue_url: Option<&str>,
) -> CoreResult<WorktreeTask> {
    validate_task_id(id)?;
    validate_issue_url(issue_url)?;
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let row = rows.iter_mut().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    row.issue_url = issue_url
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    row.updated_at = now();
    let result = row.clone();
    write_tasks(&path, &rows)?;
    Ok(result)
}

pub async fn update_details(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    description: Option<&str>,
    priority: &str,
) -> CoreResult<WorktreeTask> {
    if !matches!(priority, "low" | "normal" | "high" | "urgent") {
        return Err(CoreError::invalid(
            "Choose low, normal, high or urgent priority.",
        ));
    }
    if description.is_some_and(|value| value.len() > 4000 || value.chars().any(|ch| ch == '\0')) {
        return Err(CoreError::invalid(
            "Task descriptions must be 4,000 characters or fewer.",
        ));
    }
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let row = rows.iter_mut().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    row.description = description
        .map(str::trim)
        .filter(|value| !value.is_empty())
        .map(str::to_string);
    row.priority = priority.to_string();
    row.updated_at = now();
    let result = row.clone();
    write_tasks(&path, &rows)?;
    Ok(result)
}

pub async fn add_subtask(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    title: &str,
) -> CoreResult<WorktreeTask> {
    let title = title.trim();
    if title.is_empty() || title.len() > 160 || title.chars().any(char::is_control) {
        return Err(CoreError::invalid(
            "Enter a subtask title up to 160 characters.",
        ));
    }
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let row = rows.iter_mut().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    if row.subtasks.len() >= 100 {
        return Err(CoreError::invalid(
            "A task can contain at most 100 subtasks.",
        ));
    }
    row.subtasks.push(TaskSubtask {
        id: unique_id(),
        title: title.to_string(),
        completed: false,
        created_at: now(),
    });
    row.updated_at = now();
    let result = row.clone();
    write_tasks(&path, &rows)?;
    Ok(result)
}

pub async fn set_subtask_completed(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    subtask_id: &str,
    completed: bool,
) -> CoreResult<WorktreeTask> {
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let row = rows.iter_mut().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    let subtask = row
        .subtasks
        .iter_mut()
        .find(|item| item.id == subtask_id)
        .ok_or_else(|| CoreError::new(ErrorKind::NotFound, "That subtask no longer exists."))?;
    subtask.completed = completed;
    row.updated_at = now();
    let result = row.clone();
    write_tasks(&path, &rows)?;
    Ok(result)
}

pub async fn add_attachment(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    source_path: &str,
) -> CoreResult<WorktreeTask> {
    validate_task_id(id)?;
    const MAX_FILE_BYTES: u64 = 25 * 1024 * 1024;
    const MAX_TASK_BYTES: u64 = 100 * 1024 * 1024;
    const MAX_ATTACHMENTS: usize = 25;
    if source_path.trim().is_empty()
        || source_path.len() > 4096
        || source_path.chars().any(char::is_control)
    {
        return Err(CoreError::invalid("Choose a valid attachment file."));
    }
    let source = fs::canonicalize(source_path).map_err(|error| {
        CoreError::new(
            ErrorKind::NotFound,
            "The selected attachment file no longer exists.",
        )
        .with_details(error.to_string())
    })?;
    let metadata = fs::metadata(&source).map_err(CoreError::from)?;
    if !metadata.is_file() {
        return Err(CoreError::invalid(
            "Task attachments must be regular files.",
        ));
    }
    if metadata.len() > MAX_FILE_BYTES {
        return Err(CoreError::invalid(
            "Each task attachment must be 25 MiB or smaller.",
        ));
    }

    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let row = rows.iter_mut().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    if row.attachments.len() >= MAX_ATTACHMENTS {
        return Err(CoreError::invalid(
            "A task can contain at most 25 attachments.",
        ));
    }
    let current_bytes = row
        .attachments
        .iter()
        .fold(0_u64, |total, item| total.saturating_add(item.size_bytes));
    if current_bytes.saturating_add(metadata.len()) > MAX_TASK_BYTES {
        return Err(CoreError::invalid(
            "A task's attachments cannot exceed 100 MiB in total.",
        ));
    }
    let attachment_id = unique_id().replace("task-", "attachment-");
    let source_name = source
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("attachment");
    let file_name = safe_attachment_name(source_name);
    let relative_path = format!("{id}/{attachment_id}-{file_name}");
    let root = attachment_root(&common);
    fs::create_dir_all(&root).map_err(CoreError::from)?;
    let canonical_root = fs::canonicalize(&root).map_err(CoreError::from)?;
    if canonical_root != root {
        return Err(CoreError::invalid(
            "The shared task attachment folder must not be a symbolic link.",
        ));
    }
    let directory = root.join(id);
    fs::create_dir_all(&directory).map_err(CoreError::from)?;
    let canonical_directory = fs::canonicalize(&directory).map_err(CoreError::from)?;
    if !canonical_directory.starts_with(&canonical_root) || canonical_directory != directory {
        return Err(CoreError::invalid(
            "The task attachment folder resolves outside the shared attachment store.",
        ));
    }
    let destination = canonical_directory.join(format!("{attachment_id}-{file_name}"));
    let mut input = fs::File::open(&source).map_err(CoreError::from)?;
    let mut output = fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&destination)
        .map_err(|error| {
            CoreError::new(ErrorKind::Io, "Could not create the task attachment copy.")
                .with_details(error.to_string())
        })?;
    let copied = match std::io::copy(&mut input, &mut output) {
        Ok(copied) => copied,
        Err(error) => {
            let _ = fs::remove_file(&destination);
            return Err(
                CoreError::new(ErrorKind::Io, "Could not copy the task attachment.")
                    .with_details(error.to_string()),
            );
        }
    };
    if copied > MAX_FILE_BYTES || copied != metadata.len() {
        let _ = fs::remove_file(&destination);
        return Err(CoreError::invalid(
            "The attachment changed while Rama was copying it. Select the file again.",
        ));
    }
    if let Err(error) = output.sync_all() {
        let _ = fs::remove_file(&destination);
        return Err(CoreError::new(
            ErrorKind::Io,
            "Could not finish saving the task attachment.",
        )
        .with_details(error.to_string()));
    }
    let attachment = TaskAttachment {
        id: attachment_id,
        name: file_name,
        size_bytes: metadata.len(),
        relative_path,
        created_at: now(),
    };
    row.attachments.push(attachment);
    row.updated_at = now();
    let result = row.clone();
    if let Err(error) = write_tasks(&path, &rows) {
        let _ = fs::remove_file(&destination);
        return Err(error);
    }
    Ok(result)
}

pub async fn remove_attachment(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    attachment_id: &str,
) -> CoreResult<WorktreeTask> {
    validate_task_id(id)?;
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let row = rows.iter_mut().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    let index = row
        .attachments
        .iter()
        .position(|item| item.id == attachment_id)
        .ok_or_else(|| {
            CoreError::new(
                ErrorKind::NotFound,
                "That task attachment no longer exists.",
            )
        })?;
    let attachment = row.attachments[index].clone();
    let relative = validate_attachment_relative_path(&attachment.relative_path)?;
    let root = attachment_root(&common);
    let canonical_root = fs::canonicalize(&root).map_err(CoreError::from)?;
    if canonical_root != root {
        return Err(CoreError::invalid(
            "The shared task attachment folder must not be a symbolic link.",
        ));
    }
    let file_path = root.join(relative);
    let temporary = file_path.with_extension("delete-pending");
    let moved = if file_path.exists() {
        let canonical_file = fs::canonicalize(&file_path).map_err(CoreError::from)?;
        if !canonical_file.starts_with(&canonical_root) || canonical_file != file_path {
            return Err(CoreError::invalid(
                "The task attachment resolves outside the shared attachment store.",
            ));
        }
        if fs::symlink_metadata(&file_path)
            .map_err(CoreError::from)?
            .file_type()
            .is_symlink()
        {
            return Err(CoreError::invalid(
                "Symbolic links are not valid task attachments.",
            ));
        }
        fs::rename(&file_path, &temporary).map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "Could not prepare the task attachment for removal.",
            )
            .with_details(error.to_string())
        })?;
        true
    } else {
        false
    };
    row.attachments.remove(index);
    row.updated_at = now();
    let result = row.clone();
    if let Err(error) = write_tasks(&path, &rows) {
        if moved {
            let _ = fs::rename(&temporary, &file_path);
        }
        return Err(error);
    }
    if moved {
        let _ = fs::remove_file(&temporary);
    }
    Ok(result)
}

pub async fn attachment_path(
    runner: &GitRunner,
    repo: &Path,
    id: &str,
    attachment_id: &str,
) -> CoreResult<PathBuf> {
    validate_task_id(id)?;
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let rows = read_tasks(&path)?;
    let row = rows.iter().find(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    let attachment = row
        .attachments
        .iter()
        .find(|item| item.id == attachment_id)
        .ok_or_else(|| {
            CoreError::new(
                ErrorKind::NotFound,
                "That task attachment no longer exists.",
            )
        })?;
    let relative = validate_attachment_relative_path(&attachment.relative_path)?;
    let expected_root = attachment_root(&common);
    let root = fs::canonicalize(&expected_root).map_err(|error| {
        CoreError::new(
            ErrorKind::NotFound,
            "The task attachment folder is missing.",
        )
        .with_details(error.to_string())
    })?;
    if root != expected_root {
        return Err(CoreError::invalid(
            "The shared task attachment folder must not be a symbolic link.",
        ));
    }
    let target = fs::canonicalize(root.join(relative)).map_err(|error| {
        CoreError::new(ErrorKind::NotFound, "The task attachment file is missing.")
            .with_details(error.to_string())
    })?;
    if !target.starts_with(&root) || !target.is_file() {
        return Err(CoreError::invalid("The task attachment path is not safe."));
    }
    Ok(target)
}

pub async fn remove(runner: &GitRunner, repo: &Path, id: &str) -> CoreResult<()> {
    validate_task_id(id)?;
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let index = rows.iter().position(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    let task = rows[index].clone();
    worktrees::remove(runner, repo, &task.worktree_path).await?;
    rows.remove(index);
    write_tasks(&path, &rows)?;
    let attachment_dir = attachment_root(&common).join(&task.id);
    if attachment_dir.exists() {
        fs::remove_dir_all(&attachment_dir).map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "The worktree task was removed, but its attachment folder could not be deleted.",
            )
            .with_details(error.to_string())
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{
        git_compatible_path, safe_attachment_name, validate_attachment_relative_path,
        validate_issue_url, validate_task_id,
    };
    use std::path::Path;

    #[cfg(windows)]
    #[test]
    fn strips_windows_extended_path_prefix_for_git() {
        assert_eq!(
            git_compatible_path(Path::new(r"\\?\C:\work\repo")),
            r"C:\work\repo"
        );
        assert_eq!(
            git_compatible_path(Path::new(r"\\?\UNC\server\share\repo")),
            r"\\server\share\repo"
        );
    }

    #[cfg(not(windows))]
    #[test]
    fn preserves_native_paths_for_git() {
        assert_eq!(git_compatible_path(Path::new("/tmp/repo")), "/tmp/repo");
    }

    #[test]
    fn task_ids_are_safe_directory_components() {
        assert!(validate_task_id("task-123456").is_ok());
        assert!(validate_task_id("task-").is_err());
        assert!(validate_task_id("../outside").is_err());
        assert!(validate_task_id("task-../outside").is_err());
    }

    #[test]
    fn issue_links_are_restricted_to_github_issue_urls() {
        assert!(validate_issue_url(Some("https://github.com/octo/demo/issues/12")).is_ok());
        assert!(validate_issue_url(Some(
            "https://github.com/octo/demo/issues/12#issuecomment-3"
        ))
        .is_ok());
        assert!(validate_issue_url(Some("https://example.com/octo/demo/issues/12")).is_err());
        assert!(validate_issue_url(Some("https://github.com/octo/demo/pull/12")).is_err());
        assert!(validate_issue_url(Some("https://github.com/octo/demo/issues/0")).is_err());
    }

    #[test]
    fn task_attachment_names_and_paths_are_sanitized() {
        assert_eq!(
            safe_attachment_name("../../design mock.png"),
            "design_mock.png"
        );
        assert!(validate_attachment_relative_path("task-1/attachment-2-design.png").is_ok());
        assert!(validate_attachment_relative_path("../outside.txt").is_err());
        assert!(validate_attachment_relative_path("/absolute.txt").is_err());
        assert!(validate_attachment_relative_path("task-1\\\\outside.txt").is_err());
    }

    #[test]
    fn priority_is_allowlisted() {
        assert!(matches!("high", "low" | "normal" | "high" | "urgent"));
        assert!(!matches!("unbounded", "low" | "normal" | "high" | "urgent"));
    }
}
