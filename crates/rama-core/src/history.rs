//! Commit history, file history, blame, reference comparison and revision validation.

use crate::branches::reject_option_like;
use crate::diff::FileDiff;
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::parse::log::{self, CommitSummary, LOG_FORMAT};
use crate::parse::name_status::{self, ChangedFile};
use crate::partial::validate_repo_path;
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
    pub grep: Option<String>,
    pub author: Option<String>,
    pub since: Option<String>,
    pub until: Option<String>,
    pub pickaxe: Option<String>,
    pub follow: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CommitDetail {
    pub summary: CommitSummary,
    pub body: String,
    pub files: Vec<ChangedFile>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct BlameLine {
    pub line_number: u32,
    pub sha: String,
    pub short_sha: String,
    pub author: String,
    pub author_email: String,
    pub author_unix: i64,
    pub summary: String,
    pub content: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct CompareResult {
    pub left: String,
    pub right: String,
    pub merge_base: Option<String>,
    pub left_only: u32,
    pub right_only: u32,
    pub files: Vec<FileDiff>,
}

fn validate_filter(value: &str, label: &str) -> CoreResult<()> {
    if value.len() > 256
        || value.contains('\0')
        || value.contains('\n')
        || value.contains('\r')
    {
        return Err(CoreError::invalid(format!(
            "The {label} filter is too long or contains invalid characters."
        )));
    }
    Ok(())
}

fn validate_date(value: &str, label: &str) -> CoreResult<()> {
    if value.is_empty() {
        return Ok(());
    }
    let bytes = value.as_bytes();
    if bytes.len() != 10
        || !value.chars().enumerate().all(|(index, character)| {
            if index == 4 || index == 7 {
                character == '-'
            } else {
                character.is_ascii_digit()
            }
        })
    {
        return Err(CoreError::invalid(format!(
            "Enter {label} as YYYY-MM-DD."
        )));
    }
    Ok(())
}

pub async fn log(
    runner: &GitRunner,
    repo: &Path,
    opts: &LogOptions,
) -> CoreResult<Vec<CommitSummary>> {
    if let Some(rev) = &opts.rev {
        reject_option_like(rev, "revision")?;
    }
    if let Some(path) = &opts.path {
        validate_repo_path(path)?;
    }
    for (value, label) in [
        (opts.grep.as_deref(), "message"),
        (opts.author.as_deref(), "author"),
        (opts.pickaxe.as_deref(), "content"),
    ] {
        if let Some(value) = value {
            validate_filter(value, label)?;
        }
    }
    if let Some(since) = &opts.since {
        validate_date(since, "start date")?;
    }
    if let Some(until) = &opts.until {
        validate_date(until, "end date")?;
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
        format!("--max-count={}", opts.limit.clamp(1, 500)),
        format!("--skip={}", opts.skip),
    ];

    if opts.follow && opts.path.is_some() {
        args.push("--follow".into());
    }
    if let Some(value) = opts.grep.as_deref().filter(|value| !value.trim().is_empty()) {
        args.push("--regexp-ignore-case".into());
        args.push(format!("--grep={value}"));
    }
    if let Some(value) = opts.author.as_deref().filter(|value| !value.trim().is_empty()) {
        args.push(format!("--author={value}"));
    }
    if let Some(value) = opts.since.as_deref().filter(|value| !value.is_empty()) {
        args.push(format!("--since={value} 00:00:00"));
    }
    if let Some(value) = opts.until.as_deref().filter(|value| !value.is_empty()) {
        args.push(format!("--until={value} 23:59:59"));
    }
    if let Some(value) = opts.pickaxe.as_deref().filter(|value| !value.is_empty()) {
        args.push(format!("-S{value}"));
    }
    if let Some(rev) = &opts.rev {
        args.push(rev.clone());
    }
    if let Some(path) = &opts.path {
        args.push("--".into());
        args.push(path.clone());
    }

    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = runner.run(repo, &refs).await?;
    Ok(log::parse_log(&output.stdout))
}

pub async fn commit_detail(
    runner: &GitRunner,
    repo: &Path,
    rev: &str,
) -> CoreResult<CommitDetail> {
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
    if let Some(path) = path {
        validate_repo_path(path)?;
    }
    let mut args: Vec<String> = vec![
        "show".into(),
        "--format=".into(),
        "--no-color".into(),
        "--no-ext-diff".into(),
        "-U3".into(),
        "-M".into(),
        rev.into(),
    ];
    if let Some(path) = path {
        args.push("--".into());
        args.push(path.into());
    }
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let output = runner.run(repo, &refs).await?;
    Ok(crate::diff::parse_unified(&output.stdout))
}

/// Lists the commits which changed one file, following Git-detected renames.
pub async fn file_history(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    limit: usize,
    skip: usize,
) -> CoreResult<Vec<CommitSummary>> {
    validate_repo_path(path)?;
    let opts = LogOptions {
        limit: limit.clamp(1, 500),
        skip,
        path: Some(path.to_string()),
        follow: true,
        ..Default::default()
    };
    log(runner, repo, &opts).await
}

/// Parses Git's line-porcelain format into stable, line-addressable blame records.
pub async fn file_blame(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
) -> CoreResult<Vec<BlameLine>> {
    validate_repo_path(path)?;
    let output = runner
        .run(repo, &["blame", "--line-porcelain", "--", path])
        .await?;
    let mut lines = output.stdout.lines().peekable();
    let mut result = Vec::new();

    while let Some(header) = lines.next() {
        if header.is_empty() {
            continue;
        }
        let fields: Vec<&str> = header.split_whitespace().collect();
        if fields.len() < 3
            || fields[0].len() < 7
            || !fields[0].bytes().all(|byte| byte.is_ascii_hexdigit())
        {
            continue;
        }

        let sha = fields[0].to_string();
        let line_number = fields[2].parse::<u32>().unwrap_or(0);
        let mut author = "Unknown".to_string();
        let mut author_email = String::new();
        let mut author_unix = 0i64;
        let mut summary = String::new();
        let mut content = String::new();

        for metadata in lines.by_ref() {
            if let Some(source) = metadata.strip_prefix('\t') {
                content = source.to_string();
                break;
            }
            if let Some(value) = metadata.strip_prefix("author ") {
                author = value.to_string();
            } else if let Some(value) = metadata.strip_prefix("author-mail ") {
                author_email = value.trim_matches(['<', '>']).to_string();
            } else if let Some(value) = metadata.strip_prefix("author-time ") {
                author_unix = value.parse().unwrap_or(0);
            } else if let Some(value) = metadata.strip_prefix("summary ") {
                summary = value.to_string();
            }
        }

        result.push(BlameLine {
            line_number,
            short_sha: sha.chars().take(7).collect(),
            sha,
            author,
            author_email,
            author_unix,
            summary,
            content,
        });
    }
    Ok(result)
}

/// Compares two branch, tag, or commit references. All references are resolved
/// to commit IDs before they are passed to diff/rev-list.
pub async fn compare_refs(
    runner: &GitRunner,
    repo: &Path,
    left: &str,
    right: &str,
) -> CoreResult<CompareResult> {
    let left_oid = resolve_commit(runner, repo, left).await?;
    let right_oid = resolve_commit(runner, repo, right).await?;
    if left_oid == right_oid {
        return Err(CoreError::invalid(
            "Choose two different references to compare.",
        ));
    }

    let base = runner
        .run_with(
            repo,
            &["merge-base", left_oid.as_str(), right_oid.as_str()],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let merge_base = if base.exit_code == 0 {
        Some(base.stdout.trim().to_string())
    } else {
        None
    };

    let range = format!("{left_oid}...{right_oid}");
    let counts = runner
        .run(
            repo,
            &["rev-list", "--left-right", "--count", range.as_str()],
        )
        .await?;
    let mut values = counts.stdout.split_whitespace();
    let left_only: u32 = values
        .next()
        .and_then(|value| value.parse().ok())
        .unwrap_or(0);
    let right_only: u32 = values
        .next()
        .and_then(|value| value.parse().ok())
        .unwrap_or(0);

    let diff = runner
        .run(
            repo,
            &[
                "diff",
                "--no-color",
                "--no-ext-diff",
                "-U3",
                "-M",
                left_oid.as_str(),
                right_oid.as_str(),
            ],
        )
        .await?;
    Ok(CompareResult {
        left: left_oid,
        right: right_oid,
        merge_base,
        left_only,
        right_only,
        files: crate::diff::parse_unified(&diff.stdout),
    })
}

/// Resolves a revision to a full commit id, failing if it does not name a commit.
pub async fn resolve_commit(
    runner: &GitRunner,
    repo: &Path,
    rev: &str,
) -> CoreResult<String> {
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
            ErrorKind::NotFound,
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
        .ok_or_else(|| CoreError::new(ErrorKind::NotFound, "Commit not found."))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn filter_validation_rejects_injected_options_and_invalid_dates() {
        assert!(validate_filter("--all", "message").is_ok());
        assert!(validate_filter("bad\n--all", "message").is_err());
        assert!(validate_date("2024-02-01", "start date").is_ok());
        assert!(validate_date("yesterday", "start date").is_err());
    }
}
