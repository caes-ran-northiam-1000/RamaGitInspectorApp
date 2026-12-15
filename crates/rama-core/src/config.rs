//! Effective Git configuration with the source of each value.

use crate::error::CoreResult;
use crate::parse::config::{parse_show_origin, ConfigEntry};
use crate::runner::GitRunner;
use std::path::Path;

/// Keys the Inspector panel surfaces by default.
pub const KEY_SETTINGS: [&str; 10] = [
    "user.name",
    "user.email",
    "user.signingkey",
    "gpg.format",
    "commit.gpgsign",
    "core.autocrlf",
    "core.hookspath",
    "init.defaultbranch",
    "pull.rebase",
    "credential.helper",
];

/// Returns all config entries for the repository, including system, global, and local scopes.
pub async fn effective(
    runner: &GitRunner,
    repo: &Path,
    git_dir: &str,
) -> CoreResult<Vec<ConfigEntry>> {
    let out = runner
        .run(repo, &["config", "--show-origin", "--list"])
        .await?;
    Ok(parse_show_origin(&out.stdout, Some(git_dir)))
}

pub fn key_settings(entries: &[ConfigEntry]) -> Vec<ConfigEntry> {
    entries
        .iter()
        .filter(|e| KEY_SETTINGS.contains(&e.key.as_str()))
        .cloned()
        .collect()
}
