//! Per-repository write serialization.
//!
//! Mutations on the same repository run one at a time, so two commands can't
//! race on the index or refs. Reads do not take the lock.

use std::collections::HashMap;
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

    pub async fn acquire(&self, repo: &Path) -> OwnedMutexGuard<()> {
        let lock = {
            let mut map = self.map.lock().unwrap_or_else(|e| e.into_inner());
            map.entry(repo.to_path_buf())
                .or_insert_with(|| Arc::new(AsyncMutex::new(())))
                .clone()
        };
        lock.lock_owned().await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn second_acquire_waits_until_first_is_released() {
        let locks = RepoLocks::new();
        let path = Path::new("/tmp/repo-a");
        let first = locks.acquire(path).await;
        let pending =
            tokio::time::timeout(std::time::Duration::from_millis(50), locks.acquire(path)).await;
        assert!(
            pending.is_err(),
            "second acquire should block while the first is held"
        );
        drop(first);
        let _second = locks.acquire(path).await;
    }
}
