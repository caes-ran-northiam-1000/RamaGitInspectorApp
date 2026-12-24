//! Stash list and mutations. Dropping a stash writes a backup ref first.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::partial;
use crate::runner::{GitRunner, RunOptions};
use tempfile::Builder;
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

/// Stashes selected unstaged hunks from one file without changing the real index.
///
/// The saved commit uses Git's standard stash shape: its first parent is HEAD,
/// its second parent records the original index, and its tree is the original
/// index plus only the selected working-tree hunks. A temporary index builds
/// that tree; the real index is never written by this operation.
pub async fn save_hunks(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_indices: &[usize],
    message: Option<&str>,
) -> CoreResult<String> {
    partial::validate_repo_path(path)?;
    if hunk_indices.is_empty() {
        return Err(CoreError::invalid("Choose at least one hunk to stash."));
    }
    let message = message.map(str::trim).filter(|value| !value.is_empty());
    if message.is_some_and(|value| value.len() > 256 || value.contains('\0')) {
        return Err(CoreError::invalid(
            "The partial-stash message must be 256 characters or fewer and contain no NUL bytes.",
        ));
    }

    let diffs = partial::diff_path(runner, repo, path, false).await?;
    let file = diffs
        .iter()
        .find(|file| file.path == path)
        .or_else(|| diffs.first())
        .ok_or_else(|| {
            CoreError::new(
                ErrorKind::NotFound,
                "No working-tree changes were found for this file.",
            )
            .with_actions(["Refresh the diff and try again"])
        })?;
    if file.path != path || file.is_rename {
        return Err(CoreError::invalid(
            "Selected-hunk stashing does not support renamed paths. Stash the whole path instead.",
        ));
    }
    let patch_bytes = partial::build_patch(file, hunk_indices)?.into_bytes();

    let head = runner
        .run(repo, &["rev-parse", "--verify", "HEAD"])
        .await?;
    let head_oid = head.stdout.trim().to_string();
    let index_tree = runner
        .run(repo, &["write-tree"])
        .await
        .map_err(|error| {
            error.with_actions([
                "Resolve any unmerged index entries before stashing selected hunks",
                "Use the whole-file stash action if the index is in an unusual state",
            ])
        })?;
    let index_tree_oid = index_tree.stdout.trim().to_string();

    let branch_result = runner
        .run_with(
            repo,
            &["symbolic-ref", "--quiet", "--short", "HEAD"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let branch = if branch_result.exit_code == 0 {
        branch_result.stdout.trim()
    } else {
        "detached HEAD"
    };

    // Snapshot the user's existing index as the stash's second parent.
    let index_message = format!("index snapshot on {branch}");
    let index_commit = runner
        .run(
            repo,
            &[
                "-c",
                "commit.gpgSign=false",
                "commit-tree",
                index_tree_oid.as_str(),
                "-p",
                head_oid.as_str(),
                "-m",
                index_message.as_str(),
            ],
        )
        .await?;
    let index_commit_oid = index_commit.stdout.trim().to_string();

    // Build the stash tree in a private, disposable index. The temporary index
    // starts from the real index tree, so its diff contains only unstaged edits.
    let temporary_index = Builder::new()
        .prefix("rama-stash-index-")
        .tempfile()
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "Could not create a temporary Git index for the selected stash.",
            )
            .with_details(error.to_string())
        })?
        .into_temp_path();
    let temporary_index_path = temporary_index.to_string_lossy().into_owned();
    let temporary_env = vec![("GIT_INDEX_FILE".to_string(), temporary_index_path)];

    runner
        .run_with(
            repo,
            &["read-tree", index_tree_oid.as_str()],
            RunOptions {
                env: temporary_env.clone(),
                ..Default::default()
            },
        )
        .await?;

    runner
        .run_with(
            repo,
            &[
                "apply",
                "--cached",
                "--check",
                "--recount",
                "--whitespace=nowarn",
                "-",
            ],
            RunOptions {
                stdin: Some(patch_bytes.clone()),
                env: temporary_env.clone(),
                ..Default::default()
            },
        )
        .await
        .map_err(|error| {
            error.with_actions([
                "Refresh the diff; the selected hunks may have changed",
                "No working-tree changes have been removed",
            ])
        })?;
    runner
        .run_with(
            repo,
            &[
                "apply",
                "--cached",
                "--recount",
                "--whitespace=nowarn",
                "-",
            ],
            RunOptions {
                stdin: Some(patch_bytes.clone()),
                env: temporary_env.clone(),
                ..Default::default()
            },
        )
        .await?;
    let stash_tree = runner
        .run_with(
            repo,
            &["write-tree"],
            RunOptions {
                env: temporary_env,
                ..Default::default()
            },
        )
        .await?;
    let stash_tree_oid = stash_tree.stdout.trim().to_string();

    // Check that the patch still reverses cleanly in the worktree and that an
    // external Git process has not changed the real index during preparation.
    runner
        .run_with(
            repo,
            &[
                "apply",
                "--reverse",
                "--check",
                "--whitespace=nowarn",
                "-",
            ],
            RunOptions {
                stdin: Some(patch_bytes.clone()),
                ..Default::default()
            },
        )
        .await
        .map_err(|error| {
            error.with_actions([
                "Refresh the diff; the working file may have changed",
                "No stash has been created and no working-tree changes have been removed",
            ])
        })?;
    let current_index = runner.run(repo, &["write-tree"]).await?;
    if current_index.stdout.trim() != index_tree_oid {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            "The Git index changed while the selected stash was being prepared.",
        )
        .with_actions([
            "Refresh repository status and try again",
            "No working-tree changes have been removed",
        ]));
    }

    let stash_message = message
        .map(str::to_string)
        .unwrap_or_else(|| format!("Selected hunks from {path}"));
    let stash_commit_message = format!("WIP on {branch}: {stash_message}");
    let stash_commit = runner
        .run(
            repo,
            &[
                "-c",
                "commit.gpgSign=false",
                "commit-tree",
                stash_tree_oid.as_str(),
                "-p",
                head_oid.as_str(),
                "-p",
                index_commit_oid.as_str(),
                "-m",
                stash_commit_message.as_str(),
            ],
        )
        .await?;
    let stash_oid = stash_commit.stdout.trim().to_string();

    // Store the recovery object before touching the user's working tree.
    runner
        .run(
            repo,
            &[
                "stash",
                "store",
                "-m",
                stash_message.as_str(),
                stash_oid.as_str(),
            ],
        )
        .await?;

    if let Err(error) = runner
        .run_with(
            repo,
            &["apply", "--reverse", "--whitespace=nowarn", "-"],
            RunOptions {
                stdin: Some(patch_bytes),
                ..Default::default()
            },
        )
        .await
    {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            "The selected hunks were safely saved, but could not be removed from the working tree.",
        )
        .with_details(format!("Saved stash commit: {stash_oid}. {error}"))
        .with_actions([
            "Refresh repository status; the saved stash remains available",
            "Do not discard the original file until you have checked the working tree",
        ]));
    }

    Ok(stash_oid)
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
