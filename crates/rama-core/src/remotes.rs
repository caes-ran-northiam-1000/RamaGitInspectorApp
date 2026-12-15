//! Remote management. Fetch and push live in `sync`.

use crate::branches::reject_option_like;
use crate::error::{CoreError, CoreResult};
use crate::runner::{GitRunner, RunOptions};
use serde::Serialize;
use std::collections::BTreeMap;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RemoteInfo {
    pub name: String,
    pub fetch_url: String,
    pub push_url: Option<String>,
}

/// Remote names are limited to letters, digits, '-', '_', and '.'.
pub fn validate_remote_name(name: &str) -> CoreResult<()> {
    let ok = !name.is_empty()
        && name.len() <= 64
        && !name.starts_with('.')
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'));
    if ok {
        Ok(())
    } else {
        Err(CoreError::invalid(
            "Remote names may contain only letters, numbers, '-', '_' and '.'.",
        ))
    }
}

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<RemoteInfo>> {
    let out = runner
        .run_with(
            repo,
            &["config", "--get-regexp", r"^remote\..+\.(url|pushurl)$"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    // exit code 1 means "no matching keys", which is a valid empty result.
    let mut map: BTreeMap<String, (Option<String>, Option<String>)> = BTreeMap::new();
    for line in out.stdout.lines() {
        let Some((key, value)) = line.split_once(' ') else {
            continue;
        };
        let Some(rest) = key.strip_prefix("remote.") else {
            continue;
        };
        if let Some(name) = rest.strip_suffix(".url") {
            map.entry(name.to_string()).or_default().0 = Some(value.to_string());
        } else if let Some(name) = rest.strip_suffix(".pushurl") {
            map.entry(name.to_string()).or_default().1 = Some(value.to_string());
        }
    }
    Ok(map
        .into_iter()
        .map(|(name, (fetch, push))| RemoteInfo {
            name,
            fetch_url: fetch.unwrap_or_default(),
            push_url: push,
        })
        .collect())
}

pub async fn add(runner: &GitRunner, repo: &Path, name: &str, url: &str) -> CoreResult<()> {
    validate_remote_name(name)?;
    crate::sync::validate_remote_url(url)?;
    runner.run(repo, &["remote", "add", name, url]).await?;
    Ok(())
}

pub async fn set_url(runner: &GitRunner, repo: &Path, name: &str, url: &str) -> CoreResult<()> {
    validate_remote_name(name)?;
    crate::sync::validate_remote_url(url)?;
    runner.run(repo, &["remote", "set-url", name, url]).await?;
    Ok(())
}

pub async fn rename(runner: &GitRunner, repo: &Path, old: &str, new: &str) -> CoreResult<()> {
    validate_remote_name(old)?;
    validate_remote_name(new)?;
    runner.run(repo, &["remote", "rename", old, new]).await?;
    Ok(())
}

pub async fn remove(runner: &GitRunner, repo: &Path, name: &str) -> CoreResult<()> {
    validate_remote_name(name)?;
    reject_option_like(name, "remote")?;
    runner.run(repo, &["remote", "remove", name]).await?;
    Ok(())
}

/// Removes remote-tracking branches whose upstream no longer exists.
pub async fn prune(runner: &GitRunner, repo: &Path, name: &str) -> CoreResult<()> {
    validate_remote_name(name)?;
    runner.run(repo, &["remote", "prune", name]).await?;
    Ok(())
}
