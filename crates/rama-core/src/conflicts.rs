//! Conflict assistant: list conflicted paths, read the three sides, and mark a
//! file resolved. Sides come from the index stages (`:1:`, `:2:`, `:3:`), so
//! the view is exactly what Git recorded, not a re-merge.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::partial::validate_repo_path;
use crate::runner::{GitRunner, RunOptions};
use crate::status;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ConflictSides {
    pub path: String,
    /// Stage 1: the common ancestor. None when both sides added the file.
    pub base: Option<String>,
    /// Stage 2: the branch you are on (ours). None when this side deleted the file.
    pub ours: Option<String>,
    /// Stage 3: the incoming branch (theirs). None when that side deleted the file.
    pub theirs: Option<String>,
    /// True when the working-tree copy still contains conflict markers.
    pub has_markers: bool,
    pub is_binary: bool,
    /// Working-tree content for the merge editor; omitted for binary or invalid UTF-8 files.
    pub working: Option<String>,
}

pub const MARKER_PREFIXES: [&str; 3] = ["<<<<<<< ", "=======", ">>>>>>> "];

/// Returns true when any line starts with a conflict marker.
pub fn contains_markers(text: &str) -> bool {
    text.lines()
        .any(|line| MARKER_PREFIXES.iter().any(|p| line.starts_with(p)))
}

/// Lists conflicted paths from a fresh status read.
pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<String>> {
    let snapshot = status::snapshot(runner, repo).await?;
    Ok(snapshot.conflicted.into_iter().map(|e| e.path).collect())
}

async fn stage(runner: &GitRunner, repo: &Path, n: u8, path: &str) -> CoreResult<Option<String>> {
    let spec = format!(":{n}:{path}");
    let out = runner
        .run_with(
            repo,
            &["show", spec.as_str()],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    Ok(if out.exit_code == 0 {
        Some(out.stdout)
    } else {
        None
    })
}

/// Reads all three index stages and the working-tree markers for one path.
pub async fn sides(runner: &GitRunner, repo: &Path, path: &str) -> CoreResult<ConflictSides> {
    validate_repo_path(path)?;
    let base = stage(runner, repo, 1, path).await?;
    let ours = stage(runner, repo, 2, path).await?;
    let theirs = stage(runner, repo, 3, path).await?;
    if ours.is_none() && theirs.is_none() && base.is_none() {
        return Err(CoreError::new(
            ErrorKind::NotFound,
            format!("{path} is not in conflict."),
        ));
    }
    let working = std::fs::read(repo.join(path)).unwrap_or_default();
    let working_text = String::from_utf8(working.clone()).ok();
    let is_binary = working.contains(&0) || working_text.is_none();
    let has_markers = !is_binary && working_text.as_deref().is_some_and(contains_markers);
    Ok(ConflictSides {
        path: path.to_string(),
        base,
        ours,
        theirs,
        has_markers,
        is_binary,
        working: if is_binary { None } else { working_text },
    })
}

/// Stages a resolved file with `git add`. Refuses while conflict markers remain,
/// unless `force` is set, so an unfinished edit is not staged by accident.
pub async fn mark_resolved(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    force: bool,
) -> CoreResult<()> {
    validate_repo_path(path)?;
    if !force {
        let working = std::fs::read(repo.join(path)).map_err(|e| {
            CoreError::new(ErrorKind::Io, format!("Could not read {path}."))
                .with_details(e.to_string())
        })?;
        if !working.contains(&0) && contains_markers(&String::from_utf8_lossy(&working)) {
            return Err(CoreError::new(
                ErrorKind::Conflict,
                format!("{path} still contains conflict markers."),
            )
            .with_actions([
                "Edit the file to remove the markers",
                "Mark it resolved anyway",
            ]));
        }
    }
    runner.run(repo, &["add", "--", path]).await?;
    Ok(())
}

fn safe_write_conflict_file(repo: &Path, path: &str, contents: &str) -> CoreResult<()> {
    let root = std::fs::canonicalize(repo).map_err(CoreError::from)?;
    let requested = PathBuf::from(path);
    let parent = requested
        .parent()
        .filter(|parent| !parent.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    let parent = std::fs::canonicalize(root.join(parent)).map_err(|error| {
        CoreError::new(
            ErrorKind::Io,
            format!("Could not resolve the parent folder for {path}."),
        )
        .with_details(error.to_string())
    })?;
    if !parent.starts_with(&root) {
        return Err(CoreError::invalid(
            "The conflict path escapes the repository.",
        ));
    }
    let name = requested
        .file_name()
        .ok_or_else(|| CoreError::invalid("Choose a file path."))?;
    let target = parent.join(name);
    match std::fs::symlink_metadata(&target) {
        Ok(metadata) => {
            if metadata.file_type().is_symlink() || !metadata.is_file() {
                return Err(CoreError::invalid(
                    "The conflict path must be a regular file.",
                ));
            }
            let resolved = std::fs::canonicalize(&target).map_err(CoreError::from)?;
            if !resolved.starts_with(&root) {
                return Err(CoreError::invalid(
                    "The conflict path escapes the repository.",
                ));
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
        Err(error) => return Err(CoreError::from(error)),
    }
    std::fs::write(&target, contents).map_err(CoreError::from)
}

/// Writes an edited resolution beneath the repository root, rejects symlink escapes, and stages it.
pub async fn save_resolution(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    contents: &str,
) -> CoreResult<()> {
    validate_repo_path(path)?;
    if contents.contains('\0') {
        return Err(CoreError::invalid(
            "Binary conflict contents cannot be edited as text.",
        ));
    }
    if contains_markers(contents) {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            "The edited resolution still contains conflict markers.",
        )
        .with_actions(["Remove the conflict markers, then save again"]));
    }
    if contents.len() > 8 * 1024 * 1024 {
        return Err(CoreError::invalid(
            "A conflict resolution cannot exceed 8 MB.",
        ));
    }
    safe_write_conflict_file(repo, path, contents)
        .map_err(|error| error.with_details(format!("Could not save the resolution for {path}")))?;
    mark_resolved(runner, repo, path, false).await?;
    Ok(())
}

/// Takes one index side for a path and stages it. Base is available when stage 1 exists.
pub async fn take_side(runner: &GitRunner, repo: &Path, path: &str, side: &str) -> CoreResult<()> {
    validate_repo_path(path)?;
    if side == "base" {
        let Some(contents) = stage(runner, repo, 1, path).await? else {
            runner.run(repo, &["rm", "--force", "--", path]).await?;
            return Ok(());
        };
        if contents.contains('\0') {
            return Err(CoreError::invalid(
                "Binary base versions cannot be selected as text.",
            ));
        }
        safe_write_conflict_file(repo, path, &contents)?;
        runner.run(repo, &["add", "--", path]).await?;
        return Ok(());
    }
    let (flag, stage_number) = match side {
        "ours" => ("--ours", 2),
        "theirs" => ("--theirs", 3),
        _ => return Err(CoreError::invalid("Choose base, ours or theirs.")),
    };
    if stage(runner, repo, stage_number, path).await?.is_none() {
        // The chosen side deleted this path. Stage that deletion instead of
        // asking checkout to restore a blob that does not exist in that stage.
        runner.run(repo, &["rm", "--force", "--", path]).await?;
        return Ok(());
    }
    runner.run(repo, &["checkout", flag, "--", path]).await?;
    runner.run(repo, &["add", "--", path]).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_markers_only_at_line_start() {
        assert!(contains_markers(
            "a\n<<<<<<< HEAD\nb\n=======\nc\n>>>>>>> topic\n"
        ));
        assert!(!contains_markers("let x = \"<<<<<<< not a marker\";"));
    }
}
