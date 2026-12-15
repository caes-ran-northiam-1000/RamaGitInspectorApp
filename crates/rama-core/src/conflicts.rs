//! Conflict assistant: list conflicted paths, read the three sides, and mark a
//! file resolved. Sides come from the index stages (`:1:`, `:2:`, `:3:`), so
//! the view is exactly what Git recorded, not a re-merge.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::partial::validate_repo_path;
use crate::runner::{GitRunner, RunOptions};
use crate::status;
use serde::Serialize;
use std::path::Path;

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
    let is_binary = working.contains(&0);
    let has_markers = !is_binary && contains_markers(&String::from_utf8_lossy(&working));
    Ok(ConflictSides {
        path: path.to_string(),
        base,
        ours,
        theirs,
        has_markers,
        is_binary,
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

/// Takes one whole side for a path, then stages it. `side` is "ours" or "theirs".
pub async fn take_side(runner: &GitRunner, repo: &Path, path: &str, side: &str) -> CoreResult<()> {
    validate_repo_path(path)?;
    let flag = match side {
        "ours" => "--ours",
        "theirs" => "--theirs",
        _ => return Err(CoreError::invalid("Choose ours or theirs.")),
    };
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
