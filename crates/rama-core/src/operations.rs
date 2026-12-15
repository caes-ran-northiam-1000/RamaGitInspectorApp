//! The in-progress operation after a conflict: merge, rebase, cherry-pick or revert.
//!
//! Continue, skip and abort work on whichever operation Git reports as active.
//! Continue is refused while conflicted files remain, so a half-resolved file
//! is never committed by accident. The message editor is disabled
//! (`GIT_EDITOR=true`), so continuing keeps the message Git prepared.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::{GitRunner, RunOptions};
use crate::status;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum OperationKind {
    Merge,
    Rebase,
    CherryPick,
    Revert,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct OperationStatus {
    pub kind: Option<OperationKind>,
    /// Commit being replayed (rebase only), counted from 1.
    pub current: Option<u32>,
    /// Total commits in the rebase plan.
    pub total: Option<u32>,
    /// Files still listed as conflicted.
    pub conflicts: usize,
    /// Only rebase can skip the current commit.
    pub can_skip: bool,
}

/// Reads the active operation. Merge, rebase, cherry-pick and revert are checked in that order.
pub async fn status(runner: &GitRunner, repo: &Path) -> CoreResult<OperationStatus> {
    let snap = status::snapshot(runner, repo).await?;
    let conflicts = snap.conflicted.len();
    let kind = if snap.in_progress.merge {
        Some(OperationKind::Merge)
    } else if snap.in_progress.rebase {
        Some(OperationKind::Rebase)
    } else if snap.in_progress.cherry_pick {
        Some(OperationKind::CherryPick)
    } else if snap.in_progress.revert {
        Some(OperationKind::Revert)
    } else {
        None
    };
    let (current, total) = if kind == Some(OperationKind::Rebase) {
        rebase_progress(runner, repo).await
    } else {
        (None, None)
    };
    Ok(OperationStatus {
        kind,
        current,
        total,
        conflicts,
        can_skip: kind == Some(OperationKind::Rebase),
    })
}

/// Reads `msgnum` and `end` from the rebase state directory (merge backend or apply backend).
async fn rebase_progress(runner: &GitRunner, repo: &Path) -> (Option<u32>, Option<u32>) {
    let Ok(out) = runner.run(repo, &["rev-parse", "--absolute-git-dir"]).await else {
        return (None, None);
    };
    let git_dir = std::path::PathBuf::from(out.stdout.trim());
    let found = read_in(&git_dir.join("rebase-merge"), "msgnum", "end")
        .or_else(|| read_in(&git_dir.join("rebase-apply"), "next", "last"));
    match found {
        Some((c, t)) => (Some(c), Some(t)),
        None => (None, None),
    }
}

fn read_in(dir: &Path, a: &str, b: &str) -> Option<(u32, u32)> {
    let current = std::fs::read_to_string(dir.join(a))
        .ok()?
        .trim()
        .parse()
        .ok()?;
    let total = std::fs::read_to_string(dir.join(b))
        .ok()?
        .trim()
        .parse()
        .ok()?;
    Some((current, total))
}

async fn ensure_no_conflicts(runner: &GitRunner, repo: &Path) -> CoreResult<()> {
    let snap = status::snapshot(runner, repo).await?;
    if !snap.conflicted.is_empty() {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            format!("{} file(s) still have conflicts.", snap.conflicted.len()),
        )
        .with_actions([
            "Resolve each file in the Conflict assistant",
            "Then continue",
        ]));
    }
    Ok(())
}

/// Continues the active merge, rebase, cherry-pick or revert after conflicts are resolved.
pub async fn continue_operation(runner: &GitRunner, repo: &Path) -> CoreResult<()> {
    let current = status(runner, repo).await?;
    let args: &[&str] = match current.kind {
        Some(OperationKind::Merge) => &["merge", "--continue"],
        Some(OperationKind::Rebase) => &["rebase", "--continue"],
        Some(OperationKind::CherryPick) => &["cherry-pick", "--continue"],
        Some(OperationKind::Revert) => &["revert", "--continue"],
        None => return Err(CoreError::invalid("Nothing is in progress.")),
    };
    ensure_no_conflicts(runner, repo).await?;
    runner
        .run_with(
            repo,
            args,
            RunOptions {
                env: vec![("GIT_EDITOR".to_string(), "true".to_string())],
                ..Default::default()
            },
        )
        .await
        .map(|_| ())
        .map_err(|e| {
            if e.kind == ErrorKind::Conflict {
                e.with_actions(["Resolve the remaining conflicts, then continue again"])
            } else {
                e
            }
        })
}

/// Skips the commit that conflicts during a rebase and moves on. Other operations cannot skip.
pub async fn skip_commit(runner: &GitRunner, repo: &Path) -> CoreResult<()> {
    let current = status(runner, repo).await?;
    if current.kind != Some(OperationKind::Rebase) {
        return Err(CoreError::invalid("Only a rebase can skip a commit."));
    }
    runner
        .run_with(
            repo,
            &["rebase", "--skip"],
            RunOptions {
                env: vec![("GIT_EDITOR".to_string(), "true".to_string())],
                ..Default::default()
            },
        )
        .await
        .map(|_| ())
}
