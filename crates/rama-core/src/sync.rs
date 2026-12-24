//! Network operations: clone, fetch, pull, and push.
//!
//! Every operation passes `--progress` so Git emits stage progress on stderr,
//! which the runner streams to the caller. Force push is intentionally not
//! implemented here; `--force-with-lease` is deferred past the MVP.

use crate::branches::reject_option_like;
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::{GitRunner, ProgressFn, RunOptions};
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PullStrategy {
    FastForwardOnly,
    Merge,
    Rebase,
}

/// Accepts HTTPS, SSH, scp-style `git@host:path`, and local paths.
/// Rejects `ext::` and `fd::` transports, which can execute commands.
pub fn validate_remote_url(url: &str) -> CoreResult<()> {
    let u = url.trim();
    if u.is_empty() {
        return Err(CoreError::invalid("Enter a remote URL."));
    }
    if u.starts_with('-') || u.contains('\n') || u.contains('\0') {
        return Err(CoreError::invalid("That URL is not allowed."));
    }
    let lower = u.to_ascii_lowercase();
    if lower.starts_with("ext::") || lower.starts_with("fd::") {
        return Err(CoreError::not_allowed(
            "Custom transport helpers are not allowed for security reasons.",
        ));
    }
    let allowed = lower.starts_with("https://")
        || lower.starts_with("http://")
        || lower.starts_with("ssh://")
        || lower.starts_with("git@")
        || lower.starts_with("file://")
        || Path::new(u).is_absolute();
    if !allowed {
        return Err(CoreError::invalid(
            "Use an HTTPS or SSH URL, for example https://github.com/owner/repo.git.",
        ));
    }
    Ok(())
}

pub async fn fetch(
    runner: &GitRunner,
    repo: &Path,
    remote: Option<&str>,
    prune: bool,
    op_id: Option<String>,
    progress: Option<ProgressFn<'_>>,
    env: Vec<(String, String)>,
) -> CoreResult<()> {
    let mut args: Vec<&str> = vec!["fetch", "--progress"];
    if prune {
        args.push("--prune");
    }
    match remote {
        Some(r) => {
            reject_option_like(r, "remote")?;
            args.push(r);
        }
        None => args.push("--all"),
    }
    runner
        .run_with(
            repo,
            &args,
            RunOptions {
                op_id,
                progress,
                env,
                ..Default::default()
            },
        )
        .await?;
    Ok(())
}

pub struct PullOptions<'a> {
    pub strategy: PullStrategy,
    pub remote: Option<&'a str>,
    pub branch: Option<&'a str>,
    pub op_id: Option<String>,
    pub progress: Option<ProgressFn<'a>>,
    pub env: Vec<(String, String)>,
}

pub async fn pull(
    runner: &GitRunner,
    repo: &Path,
    options: PullOptions<'_>,
) -> CoreResult<()> {
    let PullOptions {
        strategy,
        remote,
        branch,
        op_id,
        progress,
        env,
    } = options;
    let strategy_flag = match strategy {
        PullStrategy::FastForwardOnly => "--ff-only",
        PullStrategy::Merge => "--no-rebase",
        PullStrategy::Rebase => "--rebase",
    };
    let mut args: Vec<&str> = vec!["pull", "--progress", strategy_flag];
    if let Some(r) = remote {
        reject_option_like(r, "remote")?;
        args.push(r);
        if let Some(b) = branch {
            reject_option_like(b, "branch")?;
            args.push(b);
        }
    }
    runner
        .run_with(
            repo,
            &args,
            RunOptions {
                op_id,
                progress,
                env,
                ..Default::default()
            },
        )
        .await
        .map_err(|e| {
            if e.kind == ErrorKind::Conflict {
                e.with_actions([
                    "Resolve the conflicts, stage the files, then continue",
                    "Or abort the operation",
                ])
            } else {
                e
            }
        })?;
    Ok(())
}

/// Pushes without force. `refspec` defaults to pushing the current branch.
#[allow(clippy::too_many_arguments)]
pub async fn push(
    runner: &GitRunner,
    repo: &Path,
    remote: &str,
    refspec: Option<&str>,
    set_upstream: bool,
    op_id: Option<String>,
    progress: Option<ProgressFn<'_>>,
    env: Vec<(String, String)>,
) -> CoreResult<()> {
    reject_option_like(remote, "remote")?;
    let mut args: Vec<&str> = vec!["push", "--progress"];
    if set_upstream {
        args.push("--set-upstream");
    }
    args.push(remote);
    if let Some(spec) = refspec {
        reject_option_like(spec, "refspec")?;
        args.push(spec);
    }
    runner
        .run_with(
            repo,
            &args,
            RunOptions {
                op_id,
                progress,
                env,
                ..Default::default()
            },
        )
        .await?;
    Ok(())
}

/// Optional depth, cancellation, progress and per-process environment for clone.
#[derive(Default)]
pub struct CloneOptions<'a> {
    pub depth: Option<u32>,
    pub op_id: Option<String>,
    pub progress: Option<ProgressFn<'a>>,
    pub env: Vec<(String, String)>,
}

/// Clones into `parent/<name>`. If the operation is cancelled, the partial
/// directory is removed, so a cancelled clone leaves nothing behind.
pub async fn clone_repo(
    runner: &GitRunner,
    url: &str,
    parent: &Path,
    name: &str,
    options: CloneOptions<'_>,
) -> CoreResult<PathBuf> {
    validate_remote_url(url)?;
    if name.is_empty() || name.contains('/') || name == "." || name == ".." || name.starts_with('-')
    {
        return Err(CoreError::invalid("Choose a folder name without slashes."));
    }
    if !parent.is_dir() {
        return Err(CoreError::new(
            ErrorKind::NotFound,
            "The destination folder does not exist.",
        ));
    }
    let dest = parent.join(name);
    if dest.exists() {
        return Err(
            CoreError::invalid(format!("'{name}' already exists in that folder."))
                .with_actions(["Choose a different folder name"]),
        );
    }

    let depth_arg = options
        .depth
        .filter(|d| *d > 0)
        .map(|d| format!("--depth={d}"));
    let mut args: Vec<&str> = vec!["clone", "--progress"];
    if let Some(d) = depth_arg.as_deref() {
        args.push(d);
    }
    args.push("--");
    args.push(url);
    args.push(name);

    let result = runner
        .run_with(
            parent,
            &args,
            RunOptions {
                op_id: options.op_id,
                progress: options.progress,
                env: options.env,
                ..Default::default()
            },
        )
        .await;
    match result {
        Ok(_) => Ok(dest),
        Err(e) => {
            if e.kind == ErrorKind::Cancelled && dest.exists() {
                let _ = std::fs::remove_dir_all(&dest);
            }
            Err(e)
        }
    }
}

/// Force-pushes `local_ref` to `remote_ref`, but only if the remote still points at
/// `expected_remote_oid`. If someone pushed in the meantime, Git refuses.
///
/// Before pushing, the remote's current tip is saved as a backup ref so the
/// overwrite can be undone. The expected commit must exist locally, which means
/// it was fetched; otherwise the backup cannot be made and nothing is pushed.
#[allow(clippy::too_many_arguments)]
pub async fn push_force_with_lease(
    runner: &GitRunner,
    repo: &Path,
    remote: &str,
    local_ref: &str,
    remote_ref: &str,
    expected_remote_oid: &str,
    op_id: Option<String>,
    progress: Option<ProgressFn<'_>>,
    env: Vec<(String, String)>,
) -> CoreResult<String> {
    reject_option_like(remote, "remote")?;
    reject_option_like(local_ref, "local ref")?;
    reject_option_like(remote_ref, "remote ref")?;
    let hex = expected_remote_oid.len() >= 40
        && expected_remote_oid.bytes().all(|b| b.is_ascii_hexdigit());
    if !hex {
        return Err(CoreError::invalid(
            "The expected remote commit id is not valid.",
        ));
    }
    let exists = runner
        .run_with(
            repo,
            &[
                "cat-file",
                "-e",
                &format!("{expected_remote_oid}^{{commit}}"),
            ],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if exists.exit_code != 0 {
        return Err(CoreError::new(
            ErrorKind::DivergedHistory,
            "The remote's current commit is not in this repository, so it cannot be backed up.",
        )
        .with_actions([
            "Fetch the remote, then try again",
            "Push without overwriting",
        ]));
    }
    let backup =
        crate::safety::create_backup(runner, repo, "before-force-push", expected_remote_oid)
            .await?;
    let lease = format!("--force-with-lease=refs/heads/{remote_ref}:{expected_remote_oid}");
    let refspec = format!("{local_ref}:refs/heads/{remote_ref}");
    let args: Vec<&str> = vec![
        "push",
        "--progress",
        lease.as_str(),
        remote,
        refspec.as_str(),
    ];
    let result = runner
        .run_with(
            repo,
            &args,
            RunOptions {
                op_id,
                progress,
                env,
                ..Default::default()
            },
        )
        .await;
    match result {
        Ok(_) => Ok(backup),
        Err(e) => Err(e.with_details(format!("Backup kept at {backup}."))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn url_validation_blocks_helpers_and_flags() {
        assert!(validate_remote_url("https://github.com/a/b.git").is_ok());
        assert!(validate_remote_url("git@github.com:a/b.git").is_ok());
        assert!(validate_remote_url("ssh://git@host/a/b.git").is_ok());
        assert!(validate_remote_url("--upload-pack=evil").is_err());
        assert!(validate_remote_url("ext::sh -c touch% /tmp/x").is_err());
        assert!(validate_remote_url("ftp://old.example/x").is_err());
    }
}
