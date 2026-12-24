//! Submodule status from `git submodule status`. Read-only.

use crate::error::CoreResult;
use crate::runner::{GitRunner, RunOptions};
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum SubmoduleState {
    /// Checked out at the commit the superproject records.
    Clean,
    /// Checked out at a different commit than recorded.
    Moved,
    /// Has merge conflicts.
    Conflict,
    /// Registered but not initialised.
    Uninitialized,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SubmoduleEntry {
    pub path: String,
    pub sha: String,
    pub state: SubmoduleState,
    /// Output of `git describe`, when Git provides it.
    pub describe: Option<String>,
}

/// Parses one line: a status prefix (' ', '+', '-', 'U'), the sha, the path, and an optional "(describe)".
pub fn parse_line(line: &str) -> Option<SubmoduleEntry> {
    let prefix = line.chars().next()?;
    let state = match prefix {
        ' ' => SubmoduleState::Clean,
        '+' => SubmoduleState::Moved,
        'U' => SubmoduleState::Conflict,
        '-' => SubmoduleState::Uninitialized,
        _ => return None,
    };
    let rest = &line[prefix.len_utf8()..];
    let mut parts = rest.splitn(2, ' ');
    let sha = parts.next()?.to_string();
    let tail = parts.next()?.trim();
    let (path, describe) = match tail.find(" (") {
        Some(i) if tail.ends_with(')') => (
            tail[..i].to_string(),
            Some(tail[i + 2..tail.len() - 1].to_string()),
        ),
        _ => (tail.to_string(), None),
    };
    Some(SubmoduleEntry {
        path,
        sha,
        state,
        describe,
    })
}

pub fn parse_status(text: &str) -> Vec<SubmoduleEntry> {
    text.lines().filter_map(parse_line).collect()
}

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<SubmoduleEntry>> {
    let out = runner
        .run_with(repo, &["submodule", "status"], RunOptions::default())
        .await?;
    Ok(parse_status(&out.stdout))
}

/// Initializes an uninitialized submodule or updates it to the commit recorded by
/// the superproject, recursively initializing nested submodules.
pub async fn update(
    runner: &GitRunner,
    repo: &Path,
    path: Option<&str>,
    env: Vec<(String, String)>,
) -> CoreResult<()> {
    let mut args: Vec<String> = vec![
        "submodule".into(),
        "update".into(),
        "--init".into(),
        "--recursive".into(),
    ];
    if let Some(path) = path {
        crate::partial::validate_repo_path(path)?;
        args.push("--".into());
        args.push(path.into());
    }
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    runner
        .run_with(
            repo,
            &refs,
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
    fn parses_each_state() {
        let text = " 1111111111111111111111111111111111111111 libs/core (v1.2.0)\n+2222222222222222222222222222222222222222 vendor/x\n-3333333333333333333333333333333333333333 plugins/y\nU4444444444444444444444444444444444444444 z\n";
        let entries = parse_status(text);
        assert_eq!(entries.len(), 4);
        assert_eq!(entries[0].state, SubmoduleState::Clean);
        assert_eq!(entries[0].path, "libs/core");
        assert_eq!(entries[0].describe.as_deref(), Some("v1.2.0"));
        assert_eq!(entries[1].state, SubmoduleState::Moved);
        assert_eq!(entries[2].state, SubmoduleState::Uninitialized);
        assert_eq!(entries[3].state, SubmoduleState::Conflict);
    }

    #[test]
    fn ignores_garbage_lines() {
        assert!(parse_status("hello world").is_empty());
    }
}
