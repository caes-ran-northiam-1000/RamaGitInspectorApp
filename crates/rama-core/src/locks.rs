//! Git-common-directory write serialization shared by linked worktrees and
//! multiple Rama processes.
use std::collections::HashMap;
use std::fs::{self, File};
#[cfg(unix)]
use std::fs::OpenOptions;
#[cfg(unix)]
use std::os::fd::AsRawFd;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tokio::sync::{Mutex as AsyncMutex, OwnedMutexGuard};

#[derive(Default)]
pub struct RepoLocks {
    map: Mutex<HashMap<PathBuf, Arc<AsyncMutex<()>>>>,
}
pub struct RepoLockGuard {
    _local: OwnedMutexGuard<()>,
    _cross_process: Option<File>,
}

#[cfg(unix)]
fn acquire_file_lock(common: &Path) -> Option<File> {
    use std::os::raw::c_int;
    const LOCK_EX: c_int = 2;
    unsafe extern "C" {
        fn flock(fd: c_int, operation: c_int) -> c_int;
    }
    let directory = common.join("rama");
    fs::create_dir_all(&directory).ok()?;
    let path = directory.join("mutation.lock");
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(path)
        .ok()?;
    let result = unsafe { flock(file.as_raw_fd(), LOCK_EX) };
    (result == 0).then_some(file)
}
#[cfg(not(unix))]
fn acquire_file_lock(_common: &Path) -> Option<File> {
    None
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
    pub async fn acquire(&self, repo: &Path) -> RepoLockGuard {
        let key = Self::common_git_dir(repo);
        let lock = {
            let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
            map.entry(key.clone())
                .or_insert_with(|| Arc::new(AsyncMutex::new(())))
                .clone()
        };
        let local = lock.lock_owned().await;
        let cross_process = tokio::task::spawn_blocking(move || acquire_file_lock(&key))
            .await
            .ok()
            .flatten();
        RepoLockGuard {
            _local: local,
            _cross_process: cross_process,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::process::Command;
    use std::time::Duration;

    #[tokio::test]
    async fn second_acquire_waits_until_first_is_released() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("repo");
        fs::create_dir_all(&path).unwrap();
        assert!(Command::new("git")
            .args(["init", "-q"])
            .current_dir(&path)
            .status()
            .unwrap()
            .success());
        let locks = RepoLocks::new();
        let first = locks.acquire(&path).await;
        assert!(
            tokio::time::timeout(Duration::from_millis(50), locks.acquire(&path))
                .await
                .is_err()
        );
        drop(first);
        let _second = locks.acquire(&path).await;
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn independent_lock_managers_coordinate_through_the_git_common_dir() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("repo");
        fs::create_dir_all(&root).unwrap();
        assert!(Command::new("git")
            .args(["init", "-q"])
            .current_dir(&root)
            .status()
            .unwrap()
            .success());
        let first_manager = RepoLocks::new();
        let second_manager = RepoLocks::new();
        let first = first_manager.acquire(&root).await;
        let mut pending = tokio::spawn(async move { second_manager.acquire(&root).await });
        assert!(
            tokio::time::timeout(Duration::from_millis(75), &mut pending)
                .await
                .is_err()
        );
        drop(first);
        let _second = tokio::time::timeout(Duration::from_secs(2), pending)
            .await
            .unwrap()
            .unwrap();
    }

    #[tokio::test]
    async fn linked_worktrees_share_one_mutation_lock_key() {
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
                linked.to_str().unwrap()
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
