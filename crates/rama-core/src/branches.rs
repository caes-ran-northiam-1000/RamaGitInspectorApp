//! Branch listing and mutations.
//!
//! Destructive changes (delete) write a backup ref first. Names are validated by
//! Git's own rules via `git check-ref-format --branch`.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::parse::refs::{self, RefRecord};
use crate::runner::{GitRunner, RunOptions};
use crate::safety;
use serde::Serialize;
use std::path::Path;

/// Literal TAB separators (see parse::refs).
pub const FORMAT: &str = "--format=%(refname)\t%(refname:short)\t%(objectname)\t%(upstream:short)\t%(upstream:track)\t%(HEAD)\t%(committerdate:unix)\t%(contents:subject)";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct BranchInfo {
    pub name: String,
    pub full_name: String,
    pub is_remote: bool,
    pub is_current: bool,
    pub oid: String,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub gone: bool,
    pub committed_unix: u64,
    pub subject: String,
}

impl From<RefRecord> for BranchInfo {
    fn from(r: RefRecord) -> Self {
        Self {
            is_remote: r.full_name.starts_with("refs/remotes/"),
            name: r.short_name,
            full_name: r.full_name,
            is_current: r.is_current,
            oid: r.oid,
            upstream: r.upstream,
            ahead: r.ahead,
            behind: r.behind,
            gone: r.gone,
            committed_unix: r.committed_unix,
            subject: r.subject,
        }
    }
}

pub fn reject_option_like(value: &str, what: &str) -> CoreResult<()> {
    if value.trim().is_empty() {
        return Err(CoreError::invalid(format!("Enter a {what}.")));
    }
    if value.starts_with('-') || value.contains('\0') || value.contains('\n') {
        return Err(CoreError::invalid(format!("That {what} is not allowed.")));
    }
    Ok(())
}

/// Validates a branch name with Git's own rules.
pub async fn validate_name(runner: &GitRunner, name: &str) -> CoreResult<()> {
    reject_option_like(name, "branch name")?;
    let out = runner
        .run_with(
            Path::new("."),
            &["check-ref-format", "--branch", name],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if out.exit_code != 0 {
        return Err(
            CoreError::invalid(format!("'{name}' is not a valid branch name.")).with_actions([
                "Avoid spaces, '..', '~', '^', ':', '?', '*', '[' and a trailing '.lock'",
            ]),
        );
    }
    Ok(())
}

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<BranchInfo>> {
    let out = runner
        .run(
            repo,
            &["for-each-ref", FORMAT, "refs/heads", "refs/remotes"],
        )
        .await?;
    Ok(refs::parse_for_each_ref(&out.stdout)
        .into_iter()
        .filter(|r| !r.full_name.ends_with("/HEAD"))
        .map(BranchInfo::from)
        .collect())
}

pub async fn create(
    runner: &GitRunner,
    repo: &Path,
    name: &str,
    start: Option<&str>,
    checkout: bool,
) -> CoreResult<()> {
    validate_name(runner, name).await?;
    if let Some(s) = start {
        reject_option_like(s, "starting point")?;
    }
    let mut args: Vec<&str> = if checkout {
        vec!["switch", "-c"]
    } else {
        vec!["branch"]
    };
    args.push(name);
    if let Some(s) = start {
        args.push(s);
    }
    runner.run(repo, &args).await?;
    Ok(())
}

/// Switches to a local branch. For a remote-tracking name such as `origin/feature`,
/// creates a local tracking branch of the same short name.
pub async fn checkout(
    runner: &GitRunner,
    repo: &Path,
    target: &str,
    is_remote: bool,
) -> CoreResult<()> {
    reject_option_like(target, "branch")?;
    if is_remote {
        let local = target
            .split_once('/')
            .map(|(_, rest)| rest)
            .unwrap_or(target);
        validate_name(runner, local).await?;
        runner
            .run(repo, &["switch", "--track", "-c", local, target])
            .await?;
    } else {
        runner.run(repo, &["switch", target]).await?;
    }
    Ok(())
}

pub async fn delete(
    runner: &GitRunner,
    repo: &Path,
    name: &str,
    force: bool,
) -> CoreResult<String> {
    reject_option_like(name, "branch")?;
    let oid = runner
        .run(repo, &["rev-parse", "--verify", name])
        .await?
        .stdout
        .trim()
        .to_string();
    let backup = safety::create_backup(runner, repo, &format!("delete-{name}"), &oid).await?;
    let flag = if force { "-D" } else { "-d" };
    runner
        .run(repo, &["branch", flag, name])
        .await
        .map_err(|e| {
            e.with_actions([
                "Merge the branch first, or use force delete",
                "The branch is backed up and can be restored",
            ])
        })?;
    Ok(backup)
}

pub async fn rename(runner: &GitRunner, repo: &Path, old: &str, new: &str) -> CoreResult<()> {
    reject_option_like(old, "branch")?;
    validate_name(runner, new).await?;
    runner.run(repo, &["branch", "-m", old, new]).await?;
    Ok(())
}

pub async fn set_upstream(
    runner: &GitRunner,
    repo: &Path,
    branch: &str,
    upstream: &str,
) -> CoreResult<()> {
    reject_option_like(branch, "branch")?;
    reject_option_like(upstream, "upstream")?;
    let track = format!("--set-upstream-to={upstream}");
    runner
        .run(repo, &["branch", track.as_str(), branch])
        .await?;
    Ok(())
}

pub async fn merge(runner: &GitRunner, repo: &Path, source: &str, target: Option<&str>) -> CoreResult<()> {
    reject_option_like(source, "branch")?;
    let args = if let Some(t) = target {
        reject_option_like(t, "target branch")?;
        vec!["merge", "--no-edit", t, source]
    } else {
        vec!["merge", "--no-edit", source]
    };
    runner
        .run(repo, &args)
        .await
        .map_err(|e| {
            if e.kind == ErrorKind::Conflict {
                e.with_actions([
                    "Resolve the conflicts, stage the files, then commit",
                    "Or abort the merge",
                ])
            } else {
                e
            }
        })?;
    Ok(())
}

pub async fn merge_abort(runner: &GitRunner, repo: &Path) -> CoreResult<()> {
    runner.run(repo, &["merge", "--abort"]).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn option_like_names_are_rejected() {
        assert!(reject_option_like("-f", "branch").is_err());
        assert!(reject_option_like("", "branch").is_err());
        assert!(reject_option_like("feature/x", "branch").is_ok());
    }

    #[test]
    fn remote_refs_are_marked_remote() {
        let info: BranchInfo = RefRecord {
            full_name: "refs/remotes/origin/dev".into(),
            short_name: "origin/dev".into(),
            oid: "a".into(),
            upstream: None,
            ahead: 0,
            behind: 0,
            gone: false,
            is_current: false,
            committed_unix: 0,
            subject: String::new(),
        }
        .into();
        assert!(info.is_remote);
    }
}
