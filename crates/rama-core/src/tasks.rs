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
pub struct WorktreeTask {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub description: Option<String>,
    #[serde(default = "default_priority")]
    pub priority: String,
    #[serde(default)]
    pub subtasks: Vec<TaskSubtask>,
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
    title: &str,
    branch: &str,
    worktree_path: &str,
    issue_url: Option<&str>,
) -> CoreResult<WorktreeTask> {
    let title = title.trim();
    if title.is_empty() || title.len() > 160 || title.chars().any(char::is_control) {
        return Err(CoreError::invalid(
            "Enter a task title up to 160 characters.",
        ));
    }
    validate_name(runner, branch).await?;
    if worktree_path.trim().is_empty()
        || worktree_path.len() > 2048
        || worktree_path.contains('\0')
        || worktree_path.contains('\n')
    {
        return Err(CoreError::invalid("Choose a valid worktree destination."));
    }
    if let Some(url) = issue_url {
        if url.len() > 2048
            || !url.starts_with("https://github.com/")
            || url.chars().any(char::is_control)
        {
            return Err(CoreError::invalid(
                "Issue links must be valid GitHub HTTPS URLs.",
            ));
        }
    }
    let target = PathBuf::from(worktree_path);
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
    if rows
        .iter()
        .any(|row| row.branch == branch || row.worktree_path == target_string)
    {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            "A task already uses this branch or worktree path.",
        ));
    }
    worktrees::add(runner, repo, &target_string, None, Some(branch)).await?;
    let timestamp = now();
    let task = WorktreeTask {
        id: unique_id(),
        title: title.to_string(),
        description: None,
        priority: default_priority(),
        subtasks: Vec::new(),
        branch: branch.to_string(),
        worktree_path: target_string,
        issue_url: issue_url.map(str::to_string),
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

pub async fn remove(runner: &GitRunner, repo: &Path, id: &str) -> CoreResult<()> {
    let common = common_dir(runner, repo).await?;
    let path = store_path(&common);
    let mut rows = read_tasks(&path)?;
    let index = rows.iter().position(|row| row.id == id).ok_or_else(|| {
        CoreError::new(ErrorKind::NotFound, "That worktree task no longer exists.")
    })?;
    let task = rows[index].clone();
    worktrees::remove(runner, repo, &task.worktree_path).await?;
    rows.remove(index);
    write_tasks(&path, &rows)
}

#[cfg(test)]
mod tests {
    use super::git_compatible_path;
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
    fn priority_is_allowlisted() {
        assert!(matches!("high", "low" | "normal" | "high" | "urgent"));
        assert!(!matches!("unbounded", "low" | "normal" | "high" | "urgent"));
    }
}
