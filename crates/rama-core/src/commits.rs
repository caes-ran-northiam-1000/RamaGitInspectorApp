//! Commit, amend, revert, and cherry-pick.
//!
//! Commit messages are sent on stdin (`--file=-`), so they are never quoted
//! into an argument or shell string.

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

/// Creates a commit from the index. Returns the new HEAD commit id.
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
    if let Err(e) = result {
        // Git prints only the hook's own output when a hook rejects a commit, so the
        // pattern matcher cannot see the word "hook". Check for installed hooks instead.
        if e.kind == crate::error::ErrorKind::GitFailed && has_commit_hooks(runner, repo).await {
            return Err(crate::error::CoreError::new(
                crate::error::ErrorKind::HookFailed,
                "A repository hook stopped this commit.",
            )
            .with_details(e.details.unwrap_or_default())
            .with_actions([
                "Read the hook output below",
                "Fix the reported problem and try again",
            ]));
        }
        return Err(e);
    }
    head_oid(runner, repo).await
}

pub async fn revert(runner: &GitRunner, repo: &Path, rev: &str) -> CoreResult<()> {
    reject_option_like(rev, "commit")?;
    runner.run(repo, &["revert", "--no-edit", rev]).await?;
    Ok(())
}

pub async fn cherry_pick(runner: &GitRunner, repo: &Path, rev: &str) -> CoreResult<()> {
    reject_option_like(rev, "commit")?;
    runner.run(repo, &["cherry-pick", rev]).await?;
    Ok(())
}

/// Aborts an in-progress merge, revert, cherry-pick, or rebase. Chooses the
/// right command by inspecting the in-progress state.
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
