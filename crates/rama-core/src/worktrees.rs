//! Linked worktrees: list, add, and remove.

use crate::branches::{reject_option_like, validate_name};
use crate::error::CoreResult;
use crate::parse::worktree::{parse_worktrees, WorktreeRecord};
use crate::runner::GitRunner;
use std::path::Path;

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<WorktreeRecord>> {
    let out = runner
        .run(repo, &["worktree", "list", "--porcelain"])
        .await?;
    Ok(parse_worktrees(&out.stdout))
}

/// Adds a worktree at `path`. Either checks out `branch` (existing), or creates
/// `new_branch` from `start` when given.
pub async fn add(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    branch: Option<&str>,
    new_branch: Option<&str>,
) -> CoreResult<()> {
    reject_option_like(path, "worktree path")?;
    let mut args: Vec<String> = vec!["worktree".into(), "add".into()];
    match (branch, new_branch) {
        (_, Some(nb)) => {
            validate_name(runner, nb).await?;
            args.push("-b".into());
            args.push(nb.into());
            args.push(path.into());
        }
        (Some(b), None) => {
            reject_option_like(b, "branch")?;
            args.push(path.into());
            args.push(b.into());
        }
        (None, None) => {
            args.push(path.into());
        }
    }
    runner.run(repo, &args).await?;
    Ok(())
}

pub async fn remove(runner: &GitRunner, repo: &Path, path: &str) -> CoreResult<()> {
    reject_option_like(path, "worktree path")?;
    runner.run(repo, &["worktree", "remove", path]).await?;
    Ok(())
}
