//! Git-common-directory write serialization shared by linked worktrees and
//! multiple Rama processes.
use std::collections::HashMap;
#[cfg(any(unix, windows))]
use std::fs::OpenOptions;
use std::fs::{self, File};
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
#[cfg(windows)]
fn acquire_file_lock(common: &Path) -> Option<File> {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    const LOCKFILE_EXCLUSIVE_LOCK: u32 = 0x0000_0002;

    #[repr(C)]
    struct Overlapped {
        internal: usize,
        internal_high: usize,
        offset: u32,
        offset_high: u32,
        event: *mut c_void,
    }

    #[link(name = "Kernel32")]
    unsafe extern "system" {
        fn LockFileEx(
            file: *mut c_void,
            flags: u32,
            reserved: u32,
            bytes_low: u32,
            bytes_high: u32,
            overlapped: *mut Overlapped,
        ) -> i32;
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
    let mut overlapped: Overlapped = unsafe { std::mem::zeroed() };
    // The file handle is synchronous, so LockFileEx waits until the byte-range
    // lock is available. The retained File releases it when the guard drops.
    let result = unsafe {
        LockFileEx(
            file.as_raw_handle() as *mut c_void,
            LOCKFILE_EXCLUSIVE_LOCK,
            0,
            1,
            0,
            &mut overlapped,
        )
    };
    (result != 0).then_some(file)
}

#[cfg(not(any(unix, windows)))]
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
    /// Serializes compound Git mutations by the common Git directory across
    /// linked worktrees and separate Rama processes.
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
    use std::process::{Command, Stdio};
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

    /// Child side of the cross-process locking test. It is a no-op during
    /// ordinary test discovery and holds the advisory lock when spawned by
    /// the parent test with the environment variables below.
    #[tokio::test]
    async fn lock_child_process_holds_file_lock() {
        let Ok(repo) = std::env::var("RAMA_LOCK_CHILD_REPO") else {
            return;
        };
        if let Ok(marker) = std::env::var("RAMA_LOCK_CHILD_STARTED") {
            fs::write(marker, b"started").unwrap();
        }
        let locks = RepoLocks::new();
        let _guard = locks.acquire(Path::new(&repo)).await;
        std::thread::sleep(Duration::from_millis(250));
    }

    #[cfg(any(unix, windows))]
    #[tokio::test]
    async fn independent_processes_coordinate_through_the_git_common_dir() {
        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("repo");
        fs::create_dir_all(&root).unwrap();
        assert!(Command::new("git")
            .args(["init", "-q"])
            .current_dir(&root)
            .status()
            .unwrap()
            .success());

        let manager = RepoLocks::new();
        let first = manager.acquire(&root).await;
        let marker = temp.path().join("child-started");
        let mut child = Command::new(std::env::current_exe().unwrap())
            .args([
                "--exact",
                "locks::tests::lock_child_process_holds_file_lock",
                "--nocapture",
            ])
            .env("RAMA_LOCK_CHILD_REPO", &root)
            .env("RAMA_LOCK_CHILD_STARTED", &marker)
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();

        tokio::time::timeout(Duration::from_secs(5), async {
            while !marker.exists() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
        })
        .await
        .expect("the lock child should start");
        tokio::time::sleep(Duration::from_millis(75)).await;
        assert!(
            child.try_wait().unwrap().is_none(),
            "a separate process must wait while the repository lock is held"
        );

        drop(first);
        let status = tokio::time::timeout(
            Duration::from_secs(5),
            tokio::task::spawn_blocking(move || child.wait()),
        )
        .await
        .expect("the child should finish after the lock is released")
        .unwrap()
        .unwrap();
        assert!(status.success());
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
