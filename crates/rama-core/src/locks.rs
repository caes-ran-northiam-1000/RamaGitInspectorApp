//! Git-common-directory write serialization shared by linked worktrees.
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};

#[derive(Default)]
pub struct RepoLocks {
    map: Mutex<HashMap<PathBuf, Arc<AsyncMutex<()>>>>,
}

impl RepoLocks {
    pub fn new() -> Self {
        Self::default()
    }

    fn common_git_dir(repo: &Path) -> PathBuf {
        let dot_git = repo.join(".git");
        let git_dir = if dot_git.is_dir() {
            fs::canonicalize(&dot_git).unwrap_or(dot_git)
        } else if let Ok(contents) = fs::read_to_string(&dot_git) {
            let Some(target) = contents.trim().strip_prefix("gitdir: ") else {
                return fs::canonicalize(repo).unwrap_or_else(|_| repo.to_path_buf());
            };
            let raw = PathBuf::from(target);
            let path = if raw.is_absolute() {
                raw
            } else {
                repo.join(raw)
            };
            fs::canonicalize(&path).unwrap_or(path)
        } else {
            return fs::canonicalize(repo).unwrap_or_else(|_| repo.to_path_buf());
        };

        let common_file = git_dir.join("commondir");
        let common = fs::read_to_string(&common_file)
            .ok()
            .map(|value| {
                let raw = PathBuf::from(value.trim());
                if raw.is_absolute() {
                    raw
                } else {
                    git_dir.join(raw)
                }
            })
            .unwrap_or(git_dir);
        fs::canonicalize(&common).unwrap_or(common)
    }

    /// Acquires the shared lock for the common Git directory. This serializes
    /// ref/index mutations even when callers operate in different worktrees.
    pub async fn acquire(&self, repo: &Path) -> OwnedMutexGuard<()> {
        let key = Self::common_git_dir(repo);
        let lock = {
            let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
            map.entry(key)
                .or_insert_with(|| Arc::new(AsyncMutex::new(())))
                .clone()
        };
        lock.lock_owned().await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;

    #[tokio::test]
    async fn second_acquire_waits_until_first_is_released() {
        let locks = RepoLocks::new();
        let path = Path::new("/tmp/repo-a");
        let first = locks.acquire(path).await;
        let pending =
            tokio::time::timeout(std::time::Duration::from_millis(50), locks.acquire(path)).await;
        assert!(
            pending.is_err(),
            "second acquire should wait while the first is held"
        );
        drop(first);
        let _second = locks.acquire(path).await;
    }

    #[tokio::test]
    async fn linked_worktrees_share_one_mutation_lock() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("root");
        let linked = temp.path().join("linked");
        fs::create_dir_all(&root).unwrap();
        assert!(Command::new("git")
            .args(["init", "-q"])
            .current_dir(&root)
            .status()
            .unwrap()
            .success());
        Command::new("git")
            .args([
                "-c",
                "user.name=Rama",
                "-c",
                "user.email=rama@example.test",
                "commit",
                "--allow-empty",
                "-m",
                "initial",
            ])
            .current_dir(&root)
            .status()
            .unwrap();
        assert!(Command::new("git")
            .args([
                "worktree",
                "add",
                "-q",
                "-b",
                "parallel",
                linked.to_str().unwrap(),
            ])
            .current_dir(&root)
            .status()
            .unwrap()
            .success());
        assert_eq!(
            RepoLocks::common_git_dir(&root),
            RepoLocks::common_git_dir(&linked)
        );
    }
}
