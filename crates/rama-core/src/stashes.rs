//! Stash list and mutations. Dropping a stash writes a backup ref first.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::{GitRunner, RunOptions};
use crate::safety;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StashEntry {
    pub index: usize,
    pub name: String,
    pub subject: String,
}

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<StashEntry>> {
    let out = runner
        .run(repo, &["stash", "list", "--format=%gd\u{1f}%gs"])
        .await?;
    Ok(out
        .stdout
        .lines()
        .enumerate()
        .filter_map(|(index, line)| {
            let (name, subject) = line.split_once('\u{1f}')?;
            Some(StashEntry {
                index,
                name: name.to_string(),
                subject: subject.to_string(),
            })
        })
        .collect())
}

pub async fn save(
    runner: &GitRunner,
    repo: &Path,
    message: Option<&str>,
    include_untracked: bool,
) -> CoreResult<()> {
    let mut args: Vec<&str> = vec!["stash", "push"];
    if include_untracked {
        args.push("--include-untracked");
    }
    let msg = message.map(str::trim).filter(|m| !m.is_empty());
    if let Some(m) = msg {
        args.push("-m");
        args.push(m);
    }
    let out = runner.run(repo, &args).await?;
    if out.stdout.contains("No local changes to save") {
        return Err(CoreError::invalid("There are no local changes to stash."));
    }
    Ok(())
}

pub async fn apply(runner: &GitRunner, repo: &Path, index: usize) -> CoreResult<()> {
    let spec = format!("stash@{{{index}}}");
    runner.run(repo, &["stash", "apply", spec.as_str()]).await?;
    Ok(())
}

pub async fn pop(runner: &GitRunner, repo: &Path, index: usize) -> CoreResult<()> {
    let spec = format!("stash@{{{index}}}");
    runner.run(repo, &["stash", "pop", spec.as_str()]).await?;
    Ok(())
}

/// Drops a stash after backing up its commit. Returns the backup ref name.
pub async fn drop(runner: &GitRunner, repo: &Path, index: usize) -> CoreResult<String> {
    let spec = format!("stash@{{{index}}}");
    let oid = runner
        .run_with(
            repo,
            &["rev-parse", "--verify", "-q", spec.as_str()],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if oid.exit_code != 0 {
        return Err(
            CoreError::new(ErrorKind::NotFound, "That stash no longer exists.")
                .with_actions(["Refresh the stash list"]),
        );
    }
    let backup =
        safety::create_backup(runner, repo, &format!("stash-{index}"), oid.stdout.trim()).await?;
    runner.run(repo, &["stash", "drop", spec.as_str()]).await?;
    Ok(backup)
}

/// Stashes only the given paths (`git stash push -- <paths>`). Everything else
/// stays in the working tree.
pub async fn save_paths(
    runner: &GitRunner,
    repo: &Path,
    message: Option<&str>,
    paths: &[String],
) -> CoreResult<()> {
    if paths.is_empty() {
        return Err(CoreError::invalid("Choose at least one file to stash."));
    }
    for p in paths {
        crate::partial::validate_repo_path(p)?;
    }
    let mut args: Vec<&str> = vec!["stash", "push"];
    let msg = message.map(str::trim).filter(|m| !m.is_empty());
    if let Some(m) = msg {
        args.push("-m");
        args.push(m);
    }
    args.push("--");
    args.extend(paths.iter().map(String::as_str));
    let out = runner.run(repo, &args).await?;
    if out.stdout.contains("No local changes to save") {
        return Err(CoreError::invalid(
            "The chosen files have no local changes to stash.",
        ));
    }
    Ok(())
}

/// Restores only the given paths from a stash, leaving the stash and every other
/// file untouched (`git checkout stash@{n} -- <paths>`). The stash is kept, so a
/// partial apply can be repeated or finished later with a full apply or drop.
pub async fn apply_paths(
    runner: &GitRunner,
    repo: &Path,
    index: usize,
    paths: &[String],
) -> CoreResult<()> {
    if paths.is_empty() {
        return Err(CoreError::invalid("Choose at least one file to restore."));
    }
    for p in paths {
        crate::partial::validate_repo_path(p)?;
    }
    let spec = format!("stash@{{{index}}}");
    let mut args: Vec<&str> = vec!["checkout", spec.as_str(), "--"];
    args.extend(paths.iter().map(String::as_str));
    runner.run(repo, &args).await?;
    Ok(())
}

/// Lists the files a stash changes, for the per-file restore picker.
pub async fn files(runner: &GitRunner, repo: &Path, index: usize) -> CoreResult<Vec<String>> {
    let spec = format!("stash@{{{index}}}");
    let out = runner
        .run(
            repo,
            &["stash", "show", "--name-only", "--format=", spec.as_str()],
        )
        .await?;
    Ok(out
        .stdout
        .lines()
        .map(str::to_string)
        .filter(|l| !l.is_empty())
        .collect())
}
