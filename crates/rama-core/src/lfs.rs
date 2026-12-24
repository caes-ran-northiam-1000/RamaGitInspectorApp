//! Git LFS inspection and controlled local operations.

use crate::error::{CoreError, CoreResult};
use crate::remotes::validate_remote_name;
use crate::runner::{GitRunner, RunOptions};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LfsStatus {
    pub installed: bool,
    pub version: Option<String>,
    pub patterns: Vec<String>,
    /// Files reported by `git lfs ls-files`. None when LFS is not installed.
    pub tracked_files: Option<usize>,
}

pub fn parse_gitattributes(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('#'))
        .filter_map(|line| {
            let mut parts = line.split_whitespace();
            let pattern = parts.next()?;
            parts
                .any(|attribute| attribute == "filter=lfs")
                .then(|| pattern.to_string())
        })
        .collect()
}

pub fn count_ls_files(text: &str) -> usize {
    text.lines().filter(|line| !line.trim().is_empty()).count()
}

pub async fn status(runner: &GitRunner, repo: &Path) -> CoreResult<LfsStatus> {
    let version_out = runner
        .run_with(
            repo,
            &["lfs", "version"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await;
    let (installed, version) = match version_out {
        Ok(output) if output.exit_code == 0 => (true, Some(output.stdout.trim().to_string())),
        _ => (false, None),
    };
    let attributes = std::fs::read_to_string(repo.join(".gitattributes")).unwrap_or_default();
    let patterns = parse_gitattributes(&attributes);
    let tracked_files = if installed {
        let output = runner
            .run_with(
                repo,
                &["lfs", "ls-files", "--name-only"],
                RunOptions {
                    allow_failure: true,
                    ..Default::default()
                },
            )
            .await?;
        (output.exit_code == 0).then(|| count_ls_files(&output.stdout))
    } else {
        None
    };
    Ok(LfsStatus {
        installed,
        version,
        patterns,
        tracked_files,
    })
}

fn validate_pattern(pattern: &str) -> CoreResult<()> {
    if pattern.trim().is_empty()
        || pattern.len() > 512
        || pattern.starts_with('-')
        || pattern.contains('\0')
        || pattern.contains('\n')
        || pattern.contains('\r')
    {
        return Err(CoreError::invalid("Enter a valid Git LFS pattern."));
    }
    Ok(())
}

/// Installs LFS hooks and configuration in this repository only.
pub async fn install_local(runner: &GitRunner, repo: &Path) -> CoreResult<()> {
    runner.run(repo, &["lfs", "install", "--local"]).await?;
    Ok(())
}

/// Starts tracking the supplied pattern by updating this repository's .gitattributes.
pub async fn track(runner: &GitRunner, repo: &Path, pattern: &str) -> CoreResult<()> {
    validate_pattern(pattern)?;
    runner.run(repo, &["lfs", "track", "--", pattern]).await?;
    Ok(())
}

/// Removes the supplied pattern from Git LFS tracking.
pub async fn untrack(runner: &GitRunner, repo: &Path, pattern: &str) -> CoreResult<()> {
    validate_pattern(pattern)?;
    runner.run(repo, &["lfs", "untrack", "--", pattern]).await?;
    Ok(())
}

/// Downloads the LFS objects required for the current checkout.
pub async fn pull(
    runner: &GitRunner,
    repo: &Path,
    remote: Option<&str>,
    env: Vec<(String, String)>,
) -> CoreResult<()> {
    if let Some(remote) = remote {
        validate_remote_name(remote)?;
    }
    match remote {
        Some(remote) => {
            runner
                .run_with(
                    repo,
                    &["lfs", "pull", remote],
                    RunOptions {
                        env,
                        ..Default::default()
                    },
                )
                .await?;
        }
        None => {
            runner
                .run_with(
                    repo,
                    &["lfs", "pull"],
                    RunOptions {
                        env,
                        ..Default::default()
                    },
                )
                .await?;
        }
    }
    Ok(())
}

/// Uploads all LFS objects reachable from the requested remote refs.
pub async fn push_all(
    runner: &GitRunner,
    repo: &Path,
    remote: &str,
    env: Vec<(String, String)>,
) -> CoreResult<()> {
    validate_remote_name(remote)?;
    runner
        .run_with(
            repo,
            &["lfs", "push", "--all", remote],
            RunOptions {
                env,
                ..Default::default()
            },
        )
        .await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_only_lfs_patterns() {
        let text = "# comment\n*.psd filter=lfs diff=lfs merge=lfs -text\n*.md text\n\nassets/** filter=lfs\n";
        assert_eq!(parse_gitattributes(text), vec!["*.psd", "assets/**"]);
    }

    #[test]
    fn counts_nonblank_ls_files_lines() {
        assert_eq!(count_ls_files("a.psd\n\nb.psd\n"), 2);
    }

    #[test]
    fn rejects_flag_like_and_invalid_patterns() {
        assert!(validate_pattern("*.psd").is_ok());
        assert!(validate_pattern("--help").is_err());
        assert!(validate_pattern("*.psd\n--all").is_err());
    }
}
