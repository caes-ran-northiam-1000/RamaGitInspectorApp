//! Application state shared by all commands.
//!
//! Repository access is limited to folders the user has explicitly opened in
//! this session. Commands receive a path from the frontend, and `authorize`
//! refuses anything outside that allow-list.

use rama_core::github::{KeyringTokenStore, TokenStore};
use rama_core::locks::RepoLocks;
use rama_core::recent::RecentStore;
use rama_core::watch::RepoWatcher;
use rama_core::{CoreError, CoreResult, GitRunner, Journal};
use std::collections::HashMap;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

pub const JOURNAL_CAPACITY: usize = 500;

pub struct AppContext {
    pub runner: GitRunner,
    pub journal: Arc<Journal>,
    pub locks: RepoLocks,
    pub recent: Mutex<RecentStore>,
    pub token_store: Arc<dyn TokenStore>,
    pub github_client_id: Option<String>,
    pub data_dir: PathBuf,
    allowed: Mutex<HashSet<PathBuf>>,
    pub watchers: Mutex<HashMap<PathBuf, RepoWatcher>>,
}

impl AppContext {
    pub fn new(data_dir: PathBuf) -> Self {
        let journal = Arc::new(Journal::with_file(
            data_dir.join("journal.jsonl"),
            JOURNAL_CAPACITY,
        ));
        Self {
            runner: GitRunner::new(journal.clone()),
            journal,
            locks: RepoLocks::new(),
            recent: Mutex::new(RecentStore::load(data_dir.join("recent.json"))),
            token_store: Arc::new(KeyringTokenStore::new()),
            github_client_id: std::env::var("RAMA_GITHUB_CLIENT_ID")
                .ok()
                .or_else(|| option_env!("RAMA_GITHUB_CLIENT_ID").map(String::from))
                .filter(|s| !s.trim().is_empty()),
            allowed: Mutex::new(HashSet::new()),
            watchers: Mutex::new(HashMap::new()),
            data_dir,
        }
    }

    pub fn allow(&self, repo: &Path) {
        self.allowed
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .insert(repo.to_path_buf());
    }

    /// Canonicalizes the path and requires that it was opened in this session.
    pub fn authorize(&self, repo: &str) -> CoreResult<PathBuf> {
        let canonical = std::fs::canonicalize(repo).map_err(|_| {
            CoreError::new(
                rama_core::ErrorKind::NotFound,
                "That repository folder no longer exists.",
            )
        })?;
        let allowed = self.allowed.lock().unwrap_or_else(|e| e.into_inner());
        if allowed.contains(&canonical) {
            Ok(canonical)
        } else {
            Err(CoreError::not_allowed("Open this repository first.")
                .with_actions(["Use File > Open to choose the folder"]))
        }
    }

    pub fn recovery_dir(&self) -> PathBuf {
        self.data_dir.join("recovery")
    }
}
