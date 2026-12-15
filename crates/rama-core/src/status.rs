//! Working-tree status snapshot, grouped for the UI.

use crate::error::CoreResult;
use crate::parse::status_v2::{self, BranchHeader, EntryRecord};
use crate::runner::GitRunner;
use serde::Serialize;
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize, PartialEq)]
pub struct InProgress {
    pub merge: bool,
    pub rebase: bool,
    pub cherry_pick: bool,
    pub revert: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct StatusSnapshot {
    pub branch: BranchHeader,
    /// Files with a staged change, excluding conflicts.
    pub staged: Vec<EntryRecord>,
    /// Files with an unstaged change, excluding untracked files and conflicts.
    pub unstaged: Vec<EntryRecord>,
    pub untracked: Vec<EntryRecord>,
    pub conflicted: Vec<EntryRecord>,
    pub in_progress: InProgress,
    pub clean: bool,
}

/// Groups parsed status entries into the lists the UI shows.
pub fn group(parsed: status_v2::ParsedStatus, in_progress: InProgress) -> StatusSnapshot {
    let mut staged = Vec::new();
    let mut unstaged = Vec::new();
    let mut untracked = Vec::new();
    let mut conflicted = Vec::new();

    for entry in parsed.entries {
        if entry.conflicted {
            conflicted.push(entry);
            continue;
        }
        if entry.untracked {
            untracked.push(entry);
            continue;
        }
        if entry.staged.is_some() {
            staged.push(entry.clone());
        }
        if entry.unstaged.is_some() {
            unstaged.push(entry);
        }
    }

    let clean =
        staged.is_empty() && unstaged.is_empty() && untracked.is_empty() && conflicted.is_empty();
    StatusSnapshot {
        branch: parsed.branch,
        staged,
        unstaged,
        untracked,
        conflicted,
        in_progress,
        clean,
    }
}

pub async fn snapshot(runner: &GitRunner, repo: &Path) -> CoreResult<StatusSnapshot> {
    let out = runner
        .run(
            repo,
            &[
                "status",
                "--porcelain=v2",
                "-z",
                "--branch",
                "--untracked-files=all",
            ],
        )
        .await?;
    let parsed = status_v2::parse(&out.stdout);
    let in_progress = in_progress(runner, repo).await?;
    Ok(group(parsed, in_progress))
}

async fn in_progress(runner: &GitRunner, repo: &Path) -> CoreResult<InProgress> {
    let git_dir = runner
        .run(repo, &["rev-parse", "--absolute-git-dir"])
        .await?;
    let dir = Path::new(git_dir.stdout.trim());
    Ok(InProgress {
        merge: dir.join("MERGE_HEAD").exists(),
        rebase: dir.join("rebase-merge").exists() || dir.join("rebase-apply").exists(),
        cherry_pick: dir.join("CHERRY_PICK_HEAD").exists(),
        revert: dir.join("REVERT_HEAD").exists(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parse::status_v2::{ChangeKind, ParsedStatus};

    fn entry(path: &str, staged: Option<ChangeKind>, unstaged: Option<ChangeKind>) -> EntryRecord {
        EntryRecord {
            path: path.into(),
            orig_path: None,
            staged,
            unstaged,
            untracked: false,
            conflicted: false,
            submodule: false,
        }
    }

    #[test]
    fn file_with_both_staged_and_unstaged_changes_appears_in_both_lists() {
        let parsed = ParsedStatus {
            branch: BranchHeader::default(),
            entries: vec![entry(
                "a.txt",
                Some(ChangeKind::Modified),
                Some(ChangeKind::Modified),
            )],
        };
        let snap = group(parsed, InProgress::default());
        assert_eq!(snap.staged.len(), 1);
        assert_eq!(snap.unstaged.len(), 1);
        assert!(!snap.clean);
    }
}
