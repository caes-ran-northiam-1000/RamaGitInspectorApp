//! Commit, amend, revert, cherry-pick and ordered cherry-pick batches.

use crate::branches::reject_option_like;
use crate::error::{CoreError, CoreResult};
use crate::runner::{GitRunner, RunOptions};
use std::path::Path;

pub const MAX_MESSAGE_BYTES: usize = 64 * 1024;

pub fn validate_message(message: &str) -> CoreResult<String> {
    let trimmed = message.trim();
    if trimmed.is_empty() {
        return Err(CoreError::invalid("Write a commit message first."));
    }
    if message.len() > MAX_MESSAGE_BYTES {
        return Err(CoreError::invalid("The commit message is too large."));
    }
    Ok(format!("{trimmed}\n"))
}

pub async fn create(
    runner: &GitRunner,
    repo: &Path,
    message: &str,
    amend: bool,
) -> CoreResult<String> {
    let body = validate_message(message)?;
    let mut args = vec!["commit", "--cleanup=strip", "--file=-"];
    if amend {
        args.push("--amend");
    }
    let result = runner
        .run_with(
            repo,
            &args,
            RunOptions {
                stdin: Some(body.into_bytes()),
                ..Default::default()
            },
        )
        .await;
    if let Err(error) = result {
        if error.kind == crate::error::ErrorKind::GitFailed && has_commit_hooks(runner, repo).await
        {
            return Err(crate::error::CoreError::new(
                crate::error::ErrorKind::HookFailed,
                "A repository hook stopped this commit.",
            )
            .with_details(error.details.unwrap_or_default())
            .with_actions([
                "Read the hook output below",
                "Fix the reported problem and try again",
            ]));
        }
        return Err(error);
    }
    head_oid(runner, repo).await
}

pub async fn revert(runner: &GitRunner, repo: &Path, rev: &str) -> CoreResult<()> {
    reject_option_like(rev, "commit")?;
    runner.run(repo, &["revert", "--no-edit", rev]).await?;
    Ok(())
}

pub async fn cherry_pick(runner: &GitRunner, repo: &Path, rev: &str) -> CoreResult<()> {
    let revisions = [rev.to_string()];
    cherry_pick_many(runner, repo, &revisions).await
}

/// Applies an ordered selection of commits. Each revision is resolved before
/// mutation; Git performs the sequence and pauses normally if a conflict occurs.
pub async fn cherry_pick_many(
    runner: &GitRunner,
    repo: &Path,
    revisions: &[String],
) -> CoreResult<()> {
    if revisions.is_empty() {
        return Err(CoreError::invalid(
            "Select at least one commit to cherry-pick.",
        ));
    }
    if revisions.len() > 64 {
        return Err(CoreError::invalid(
            "A cherry-pick queue can contain at most 64 commits.",
        ));
    }

    let mut resolved = Vec::with_capacity(revisions.len());
    let mut seen = std::collections::HashSet::new();
    for revision in revisions {
        reject_option_like(revision, "commit")?;
        let oid = crate::history::resolve_commit(runner, repo, revision).await?;
        if !seen.insert(oid.clone()) {
            return Err(CoreError::invalid(
                "The cherry-pick queue contains a duplicate commit.",
            ));
        }
        resolved.push(oid);
    }

    let mut args = vec!["cherry-pick"];
    args.extend(resolved.iter().map(String::as_str));
    runner.run(repo, &args).await?;
    Ok(())
}

/// Aborts an in-progress merge, revert, cherry-pick, or rebase.
pub async fn abort_in_progress(runner: &GitRunner, repo: &Path) -> CoreResult<()> {
    let state = crate::status::snapshot(runner, repo).await?.in_progress;
    let args: &[&str] = if state.merge {
        &["merge", "--abort"]
    } else if state.rebase {
        &["rebase", "--abort"]
    } else if state.cherry_pick {
        &["cherry-pick", "--abort"]
    } else if state.revert {
        &["revert", "--abort"]
    } else {
        return Err(CoreError::invalid("Nothing is in progress."));
    };
    runner.run(repo, args).await?;
    Ok(())
}

/// True if a `pre-commit` or `commit-msg` hook file exists in the effective hooks directory.
async fn has_commit_hooks(runner: &GitRunner, repo: &Path) -> bool {
    let Ok(out) = runner
        .run(repo, &["rev-parse", "--git-path", "hooks"])
        .await
    else {
        return false;
    };
    let hooks_dir = repo.join(out.stdout.trim());
    ["pre-commit", "commit-msg"]
        .iter()
        .any(|name| hooks_dir.join(name).is_file())
}

async fn head_oid(runner: &GitRunner, repo: &Path) -> CoreResult<String> {
    Ok(runner
        .run(repo, &["rev-parse", "HEAD"])
        .await?
        .stdout
        .trim()
        .to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn message_is_trimmed_and_terminated() {
        assert_eq!(validate_message("  Fix bug \n\n").unwrap(), "Fix bug\n");
        assert!(validate_message("   ").is_err());
    }
}
