//! Filesystem watcher. Uses FSEvents on macOS and inotify elsewhere, through the
//! `notify` crate. Events are coalesced so a burst of writes (a checkout touches
//! hundreds of files) produces one callback.

use crate::error::{CoreError, CoreResult, ErrorKind};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::path::{Component, Path};
use std::sync::mpsc;
use std::time::Duration;

/// Stops watching when dropped.
pub struct RepoWatcher {
    _watcher: RecommendedWatcher,
}

/// Quiet period after the last event before the callback runs.
pub const DEBOUNCE: Duration = Duration::from_millis(250);

/// True for paths that should not trigger a refresh: Git's object store (large,
/// and written by every fetch), and dependency or build folders.
pub fn is_noise(path: &Path) -> bool {
    let parts: Vec<_> = path
        .components()
        .filter_map(|c| match c {
            Component::Normal(s) => s.to_str(),
            _ => None,
        })
        .collect();
    for (i, part) in parts.iter().enumerate() {
        if *part == ".git" && parts.get(i + 1) == Some(&"objects") {
            return true;
        }
        if matches!(*part, "node_modules" | "target") {
            return true;
        }
    }
    false
}

impl RepoWatcher {
    pub fn start(repo: &Path, on_change: impl Fn() + Send + 'static) -> CoreResult<Self> {
        let (tx, rx) = mpsc::channel::<()>();
        let mut watcher = notify::recommended_watcher(move |res: notify::Result<Event>| {
            if let Ok(event) = res {
                if event.paths.iter().any(|p| !is_noise(p)) {
                    let _ = tx.send(());
                }
            }
        })
        .map_err(watch_error)?;
        watcher
            .watch(repo, RecursiveMode::Recursive)
            .map_err(watch_error)?;

        std::thread::spawn(move || {
            while rx.recv().is_ok() {
                loop {
                    match rx.recv_timeout(DEBOUNCE) {
                        Ok(()) => continue,
                        Err(mpsc::RecvTimeoutError::Timeout) => break,
                        Err(mpsc::RecvTimeoutError::Disconnected) => return,
                    }
                }
                on_change();
            }
        });
        Ok(Self { _watcher: watcher })
    }
}

fn watch_error(e: notify::Error) -> CoreError {
    CoreError::new(ErrorKind::Io, "Could not watch the repository for changes.")
        .with_details(e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;
    use std::time::Instant;

    #[test]
    fn ignores_object_store_and_dependency_folders() {
        assert!(is_noise(Path::new("/r/.git/objects/ab/cdef")));
        assert!(is_noise(Path::new("/r/node_modules/x/index.js")));
        assert!(!is_noise(Path::new("/r/.git/index")));
        assert!(!is_noise(Path::new("/r/src/app.ts")));
    }

    #[test]
    fn reports_a_write_once_after_debounce() {
        let dir = tempfile::tempdir().unwrap();
        let count = Arc::new(AtomicUsize::new(0));
        let c = count.clone();
        let _watcher = RepoWatcher::start(dir.path(), move || {
            c.fetch_add(1, Ordering::SeqCst);
        })
        .unwrap();
        std::fs::write(dir.path().join("a.txt"), "hello").unwrap();
        let deadline = Instant::now() + Duration::from_secs(5);
        while count.load(Ordering::SeqCst) == 0 && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(50));
        }
        assert!(count.load(Ordering::SeqCst) >= 1, "watcher did not fire");
    }
}
