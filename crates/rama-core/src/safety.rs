//! Safety net for destructive operations.
//!
//! * Backup refs: `refs/inspector/backups/<millis>-<label>` point at the commit
//!   a destructive operation is about to remove from view. They are hidden from
//!   branch listings and can be restored into a new branch.
//! * Recovery patches: discarded working-tree changes are saved as patch files
//!   in the app's recovery folder before they are thrown away.
//! * Retention: both kinds are pruned by age, with the window set by the user.

use crate::branches::{reject_option_like, validate_name};
use crate::error::{CoreError, CoreResult};
use crate::runner::GitRunner;
use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

pub const BACKUP_NAMESPACE: &str = "refs/inspector/backups";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct BackupRef {
    pub ref_name: String,
    pub oid: String,
    pub label: String,
    pub created_unix: u64,
}

pub fn now_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn sanitize_label(label: &str) -> String {
    let cleaned: String = label
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '-'
            }
        })
        .take(60)
        .collect();
    if cleaned.is_empty() {
        "operation".into()
    } else {
        cleaned
    }
}

/// Writes a backup ref at `oid` and returns its full name.
pub async fn create_backup(
    runner: &GitRunner,
    repo: &Path,
    label: &str,
    oid: &str,
) -> CoreResult<String> {
    reject_option_like(oid, "commit")?;
    let ref_name = format!(
        "{BACKUP_NAMESPACE}/{}-{}",
        now_millis(),
        sanitize_label(label)
    );
    runner
        .run(repo, &["update-ref", ref_name.as_str(), oid])
        .await?;
    Ok(ref_name)
}

pub async fn list_backups(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<BackupRef>> {
    let out = runner
        .run(
            repo,
            &[
                "for-each-ref",
                "--format=%(refname)\t%(objectname)",
                BACKUP_NAMESPACE,
            ],
        )
        .await?;
    let mut backups: Vec<BackupRef> = out
        .stdout
        .lines()
        .filter_map(|line| {
            let (ref_name, oid) = line.split_once('\t')?;
            let leaf = ref_name.strip_prefix(&format!("{BACKUP_NAMESPACE}/"))?;
            let (millis, label) = leaf.split_once('-')?;
            let millis: u128 = millis.parse().ok()?;
            Some(BackupRef {
                ref_name: ref_name.to_string(),
                oid: oid.to_string(),
                label: label.to_string(),
                created_unix: (millis / 1000) as u64,
            })
        })
        .collect();
    backups.sort_by_key(|b| std::cmp::Reverse(b.created_unix));
    Ok(backups)
}

/// Restores a backup by creating a branch at its commit. Refuses to overwrite an existing branch.
pub async fn restore_backup(
    runner: &GitRunner,
    repo: &Path,
    ref_name: &str,
    new_branch: &str,
) -> CoreResult<()> {
    if !ref_name.starts_with(&format!("{BACKUP_NAMESPACE}/")) {
        return Err(CoreError::invalid("That is not a backup reference."));
    }
    validate_name(runner, new_branch).await?;
    let branch_ref = format!("refs/heads/{new_branch}");
    let exists = runner
        .run_with(
            repo,
            &["rev-parse", "--verify", "-q", branch_ref.as_str()],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if exists.exit_code == 0 {
        return Err(
            CoreError::invalid(format!("A branch named '{new_branch}' already exists."))
                .with_actions(["Choose a different name"]),
        );
    }
    runner.run(repo, &["branch", new_branch, ref_name]).await?;
    Ok(())
}

pub async fn delete_backup(runner: &GitRunner, repo: &Path, ref_name: &str) -> CoreResult<()> {
    if !ref_name.starts_with(&format!("{BACKUP_NAMESPACE}/")) {
        return Err(CoreError::invalid("That is not a backup reference."));
    }
    runner.run(repo, &["update-ref", "-d", ref_name]).await?;
    Ok(())
}

/// Deletes backups older than `max_age_days`. Returns how many were removed.
pub async fn prune_backups(
    runner: &GitRunner,
    repo: &Path,
    max_age_days: u64,
    now_unix: u64,
) -> CoreResult<usize> {
    let cutoff = now_unix.saturating_sub(max_age_days * 86_400);
    let mut removed = 0;
    for backup in list_backups(runner, repo).await? {
        if backup.created_unix < cutoff {
            delete_backup(runner, repo, &backup.ref_name).await?;
            removed += 1;
        }
    }
    Ok(removed)
}

/// Saves a discarded change as a patch file. Returns the path written.
pub fn save_recovery_patch(
    dir: &Path,
    repo_name: &str,
    label: &str,
    patch: &str,
) -> CoreResult<PathBuf> {
    if patch.trim().is_empty() {
        return Err(CoreError::invalid("There is nothing to save."));
    }
    fs::create_dir_all(dir)?;
    let file_name = format!(
        "{}-{}-{}.patch",
        now_millis(),
        sanitize_label(repo_name),
        sanitize_label(label)
    );
    let path = dir.join(file_name);
    fs::write(&path, patch)?;
    Ok(path)
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RecoveryPatch {
    pub file_name: String,
    pub path: String,
    pub size_bytes: u64,
}

pub fn list_recovery_patches(dir: &Path) -> CoreResult<Vec<RecoveryPatch>> {
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let mut patches = Vec::new();
    for entry in fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.extension().is_some_and(|e| e == "patch") {
            patches.push(RecoveryPatch {
                file_name: entry.file_name().to_string_lossy().into_owned(),
                path: path.to_string_lossy().into_owned(),
                size_bytes: entry.metadata()?.len(),
            });
        }
    }
    patches.sort_by(|a, b| b.file_name.cmp(&a.file_name));
    Ok(patches)
}

/// Deletes recovery patches older than `max_age_days` based on their millisecond prefix.
pub fn prune_recovery_patches(dir: &Path, max_age_days: u64, now_unix: u64) -> CoreResult<usize> {
    let cutoff = now_unix.saturating_sub(max_age_days * 86_400);
    let mut removed = 0;
    for patch in list_recovery_patches(dir)? {
        let created = patch
            .file_name
            .split('-')
            .next()
            .and_then(|m| m.parse::<u128>().ok())
            .map(|m| (m / 1000) as u64)
            .unwrap_or(0);
        if created < cutoff {
            fs::remove_file(&patch.path)?;
            removed += 1;
        }
    }
    Ok(removed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels_are_sanitized_for_ref_names() {
        assert_eq!(sanitize_label("delete feature/x"), "delete-feature-x");
        assert_eq!(sanitize_label(""), "operation");
    }

    #[test]
    fn recovery_patch_round_trip_and_empty_rejection() {
        let dir = tempfile::tempdir().unwrap();
        assert!(save_recovery_patch(dir.path(), "repo", "discard", "   ").is_err());
        let path =
            save_recovery_patch(dir.path(), "repo", "discard", "diff --git a/x b/x\n").unwrap();
        assert!(path.exists());
        let listed = list_recovery_patches(dir.path()).unwrap();
        assert_eq!(listed.len(), 1);
        assert!(listed[0].file_name.ends_with("-discard.patch"));
    }
}
