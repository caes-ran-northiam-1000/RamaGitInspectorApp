//! Git LFS awareness: whether LFS is installed, which patterns `.gitattributes`
//! routes through it, and how many files Git LFS reports as tracked.

use crate::error::CoreResult;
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

/// Extracts patterns whose attributes include `filter=lfs`.
pub fn parse_gitattributes(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .filter_map(|l| {
            let mut parts = l.split_whitespace();
            let pattern = parts.next()?;
            parts
                .any(|attr| attr == "filter=lfs")
                .then(|| pattern.to_string())
        })
        .collect()
}

pub fn count_ls_files(text: &str) -> usize {
    text.lines().filter(|l| !l.trim().is_empty()).count()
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
        Ok(out) if out.exit_code == 0 => (true, Some(out.stdout.trim().to_string())),
        _ => (false, None),
    };
    let attributes = std::fs::read_to_string(repo.join(".gitattributes")).unwrap_or_default();
    let patterns = parse_gitattributes(&attributes);
    let tracked_files = if installed {
        let out = runner
            .run_with(
                repo,
                &["lfs", "ls-files", "--name-only"],
                RunOptions {
                    allow_failure: true,
                    ..Default::default()
                },
            )
            .await?;
        (out.exit_code == 0).then(|| count_ls_files(&out.stdout))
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
}
