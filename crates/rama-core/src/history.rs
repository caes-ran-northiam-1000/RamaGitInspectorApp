//! Commit history, commit detail, and revision validation.

use crate::branches::reject_option_like;
use crate::diff::FileDiff;
use crate::error::{CoreError, CoreResult};
use crate::parse::log::{self, CommitSummary, LOG_FORMAT};
use crate::parse::name_status::{self, ChangedFile};
use crate::runner::{GitRunner, RunOptions};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Default)]
pub struct LogOptions {
    pub limit: usize,
    pub skip: usize,
    pub rev: Option<String>,
    pub path: Option<String>,
    /// Computing signatures makes Git call gpg/ssh per commit, so it is opt-in.
    pub signatures: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CommitDetail {
    pub summary: CommitSummary,
    pub body: String,
    pub files: Vec<ChangedFile>,
}

pub async fn log(
    runner: &GitRunner,
    repo: &Path,
    opts: &LogOptions,
) -> CoreResult<Vec<CommitSummary>> {
    if let Some(rev) = &opts.rev {
        reject_option_like(rev, "revision")?;
    }
    let has_head = runner
        .run_with(
            repo,
            &["rev-parse", "--verify", "-q", "HEAD"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?
        .exit_code
        == 0;
    if opts.rev.is_none() && !has_head {
        return Ok(Vec::new());
    }

    let format = if opts.signatures {
        LOG_FORMAT.to_string()
    } else {
        LOG_FORMAT.replace("%G?", "")
    };
    let mut args: Vec<String> = vec![
        "log".into(),
        "-z".into(),
        format!("--format={format}"),
        format!("--max-count={}", opts.limit.max(1)),
        format!("--skip={}", opts.skip),
    ];
    if let Some(rev) = &opts.rev {
        args.push(rev.clone());
    }
    if let Some(path) = &opts.path {
        args.push("--".into());
        args.push(path.clone());
    }
    let out = runner.run(repo, &args).await?;
    Ok(log::parse_log(&out.stdout))
}

pub async fn commit_detail(runner: &GitRunner, repo: &Path, rev: &str) -> CoreResult<CommitDetail> {
    reject_option_like(rev, "commit")?;
    let summary = log_one(runner, repo, rev).await?;
    let body = runner
        .run(repo, &["log", "-1", "--format=%B", summary.sha.as_str()])
        .await?
        .stdout
        .trim_end()
        .to_string();
    let files_out = runner
        .run(
            repo,
            &[
                "diff-tree",
                "--no-commit-id",
                "-r",
                "-z",
                "--name-status",
                "-M",
                "--root",
                summary.sha.as_str(),
            ],
        )
        .await?;
    Ok(CommitDetail {
        summary,
        body,
        files: name_status::parse_name_status(&files_out.stdout),
    })
}

/// Diff of one commit against its first parent (or the empty tree for a root commit).
pub async fn commit_patch(
    runner: &GitRunner,
    repo: &Path,
    rev: &str,
    path: Option<&str>,
) -> CoreResult<Vec<FileDiff>> {
    reject_option_like(rev, "commit")?;
    let mut args: Vec<String> = vec![
        "show".into(),
        "--format=".into(),
        "--no-color".into(),
        "--no-ext-diff".into(),
        "-U3".into(),
        "-M".into(),
        rev.into(),
    ];
    if let Some(p) = path {
        args.push("--".into());
        args.push(p.into());
    }
    let out = runner.run(repo, &args).await?;
    Ok(crate::diff::parse_unified(&out.stdout))
}

/// Resolves a revision to a full commit id, failing if it does not name a commit.
pub async fn resolve_commit(runner: &GitRunner, repo: &Path, rev: &str) -> CoreResult<String> {
    reject_option_like(rev, "revision")?;
    let spec = format!("{rev}^{{commit}}");
    let out = runner
        .run_with(
            repo,
            &["rev-parse", "--verify", "-q", spec.as_str()],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if out.exit_code != 0 || out.stdout.trim().is_empty() {
        return Err(CoreError::new(
            crate::error::ErrorKind::NotFound,
            format!("'{rev}' does not name a commit."),
        )
        .with_actions(["Check the branch, tag, or hash"]));
    }
    Ok(out.stdout.trim().to_string())
}

async fn log_one(runner: &GitRunner, repo: &Path, rev: &str) -> CoreResult<CommitSummary> {
    let full = resolve_commit(runner, repo, rev).await?;
    let format_arg = format!("--format={LOG_FORMAT}");
    let out = runner
        .run(
            repo,
            &["log", "-z", "-1", format_arg.as_str(), full.as_str()],
        )
        .await?;
    log::parse_log(&out.stdout)
        .into_iter()
        .next()
        .ok_or_else(|| CoreError::new(crate::error::ErrorKind::NotFound, "Commit not found."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reject_option_like_blocks_flag_injection() {
        assert!(reject_option_like("--output=/etc/x", "revision").is_err());
        assert!(reject_option_like("main", "revision").is_ok());
    }
}
