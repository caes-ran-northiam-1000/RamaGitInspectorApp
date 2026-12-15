//! Shared helpers for integration tests. Every test builds real Git repositories
//! in a temporary directory; nothing is mocked.

#![allow(dead_code)]

use rama_core::{GitRunner, Journal};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use tempfile::TempDir;

pub struct Fixture {
    pub root: TempDir,
    pub repo: PathBuf,
    pub runner: GitRunner,
    pub journal: Arc<Journal>,
}

pub fn runner() -> (GitRunner, Arc<Journal>) {
    let journal = Arc::new(Journal::in_memory(500));
    (GitRunner::new(journal.clone()), journal)
}

/// Runs Git synchronously for test setup and asserts success.
pub fn git(cwd: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .current_dir(cwd)
        .args(args)
        .env("GIT_AUTHOR_DATE", "2024-01-01T10:00:00Z")
        .env("GIT_COMMITTER_DATE", "2024-01-01T10:00:00Z")
        .env("GIT_CONFIG_COUNT", "1")
        .env("GIT_CONFIG_KEY_0", "safe.bareRepository")
        .env("GIT_CONFIG_VALUE_0", "all")
        .output()
        .expect("git must be installed for integration tests");
    assert!(
        out.status.success(),
        "git {:?} failed: {}",
        args,
        String::from_utf8_lossy(&out.stderr)
    );
    String::from_utf8_lossy(&out.stdout).into_owned()
}

/// A repository on `main` with a configured identity and one commit containing `README.md`.
pub fn repo_with_commit() -> Fixture {
    let root = tempfile::tempdir().expect("tempdir");
    let repo = root.path().join("repo");
    std::fs::create_dir_all(&repo).unwrap();
    git(&repo, &["init", "-q", "-b", "main"]);
    git(&repo, &["config", "user.name", "Test User"]);
    git(&repo, &["config", "user.email", "test@example.com"]);
    git(&repo, &["config", "commit.gpgsign", "false"]);
    write(&repo, "README.md", "# Test\n");
    git(&repo, &["add", "README.md"]);
    git(&repo, &["commit", "-q", "-m", "Initial commit"]);
    let (runner, journal) = runner();
    Fixture {
        root,
        repo,
        runner,
        journal,
    }
}

pub fn write(repo: &Path, rel: &str, content: &str) {
    let path = repo.join(rel);
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    std::fs::write(path, content).unwrap();
}

pub fn read(repo: &Path, rel: &str) -> String {
    std::fs::read_to_string(repo.join(rel)).unwrap()
}
