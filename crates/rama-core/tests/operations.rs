mod common;

use common::{git, read, repo_with_commit, write, Fixture};
use rama_core::conflicts;
use rama_core::operations::{self, OperationKind};
use rama_core::stashes;
use rama_core::ErrorKind;
use std::path::Path;

fn sha(repo: &Path, rev: &str) -> String {
    git(repo, &["rev-parse", rev]).trim().to_string()
}

/// `main` and `topic` both change `x.txt` from the same base, so replaying topic onto main conflicts.
/// Topic also has a second commit that touches a different file, so a skip has something to keep.
fn rebase_with_conflict(f: &Fixture) -> String {
    let r = &f.repo;
    write(r, "x.txt", "base\n");
    git(r, &["add", "x.txt"]);
    git(r, &["commit", "-q", "-m", "base x"]);
    git(r, &["checkout", "-q", "-b", "topic"]);
    write(r, "x.txt", "topic\n");
    git(r, &["commit", "-qam", "topic x"]);
    write(r, "y.txt", "y\n");
    git(r, &["add", "y.txt"]);
    git(r, &["commit", "-q", "-m", "topic y"]);
    let topic_head = sha(r, "HEAD");
    git(r, &["checkout", "-q", "main"]);
    write(r, "x.txt", "main\n");
    git(r, &["commit", "-qam", "main x"]);
    git(r, &["checkout", "-q", "topic"]);
    let ok = std::process::Command::new("git")
        .current_dir(r)
        .args(["rebase", "main"])
        .status()
        .unwrap()
        .success();
    assert!(!ok, "rebase should stop on conflict");
    topic_head
}

#[tokio::test]
async fn status_reports_an_active_rebase_with_progress_and_conflicts() {
    let f = repo_with_commit();
    rebase_with_conflict(&f);
    let st = operations::status(&f.runner, &f.repo).await.unwrap();
    assert_eq!(st.kind, Some(OperationKind::Rebase));
    assert_eq!(st.conflicts, 1);
    assert!(st.can_skip);
    assert_eq!((st.current, st.total), (Some(1), Some(2)));
}

#[tokio::test]
async fn continue_is_refused_while_conflicts_remain() {
    let f = repo_with_commit();
    rebase_with_conflict(&f);
    let err = operations::continue_operation(&f.runner, &f.repo)
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Conflict);
    assert_eq!(
        operations::status(&f.runner, &f.repo).await.unwrap().kind,
        Some(OperationKind::Rebase)
    );
}

#[tokio::test]
async fn resolving_then_continuing_finishes_the_rebase() {
    let f = repo_with_commit();
    let r = &f.repo;
    rebase_with_conflict(&f);
    write(r, "x.txt", "resolved\n");
    conflicts::mark_resolved(&f.runner, r, "x.txt", false)
        .await
        .unwrap();
    operations::continue_operation(&f.runner, r).await.unwrap();
    let st = operations::status(&f.runner, r).await.unwrap();
    assert_eq!(st.kind, None);
    assert_eq!(read(r, "x.txt"), "resolved\n");
    assert!(
        r.join("y.txt").exists(),
        "the second commit must still be replayed"
    );
}

#[tokio::test]
async fn abort_restores_the_branch_to_where_it_was() {
    let f = repo_with_commit();
    let topic_head = rebase_with_conflict(&f);
    rama_core::commits::abort_in_progress(&f.runner, &f.repo)
        .await
        .unwrap();
    assert_eq!(
        operations::status(&f.runner, &f.repo).await.unwrap().kind,
        None
    );
    assert_eq!(sha(&f.repo, "HEAD"), topic_head);
}

#[tokio::test]
async fn skip_drops_the_conflicting_commit_and_keeps_the_rest() {
    let f = repo_with_commit();
    let r = &f.repo;
    rebase_with_conflict(&f);
    operations::skip_commit(&f.runner, r).await.unwrap();
    // The conflicting "topic x" commit is skipped; "topic y" is replayed.
    let st = operations::status(&f.runner, r).await.unwrap();
    assert_eq!(st.kind, None);
    assert_eq!(read(r, "x.txt"), "main\n");
    assert!(r.join("y.txt").exists());
}

#[tokio::test]
async fn merge_conflict_can_be_resolved_and_continued() {
    let f = repo_with_commit();
    let r = &f.repo;
    write(r, "m.txt", "base\n");
    git(r, &["add", "m.txt"]);
    git(r, &["commit", "-q", "-m", "base m"]);
    git(r, &["checkout", "-q", "-b", "side"]);
    write(r, "m.txt", "side\n");
    git(r, &["commit", "-qam", "side m"]);
    git(r, &["checkout", "-q", "main"]);
    write(r, "m.txt", "main\n");
    git(r, &["commit", "-qam", "main m"]);
    let merged = std::process::Command::new("git")
        .current_dir(r)
        .args(["merge", "side"])
        .status()
        .unwrap()
        .success();
    assert!(!merged);
    assert_eq!(
        operations::status(&f.runner, r).await.unwrap().kind,
        Some(OperationKind::Merge)
    );
    write(r, "m.txt", "both\n");
    conflicts::mark_resolved(&f.runner, r, "m.txt", false)
        .await
        .unwrap();
    operations::continue_operation(&f.runner, r).await.unwrap();
    assert_eq!(operations::status(&f.runner, r).await.unwrap().kind, None);
    assert_eq!(
        git(r, &["rev-list", "--parents", "-n", "1", "HEAD"])
            .split_whitespace()
            .count(),
        3,
        "merge commit has two parents"
    );
}

#[tokio::test]
async fn stash_files_lists_what_the_stash_changes() {
    let f = repo_with_commit();
    let r = &f.repo;
    write(r, "a.txt", "a\n");
    write(r, "b.txt", "b\n");
    git(r, &["add", "a.txt", "b.txt"]);
    git(r, &["commit", "-q", "-m", "ab"]);
    write(r, "a.txt", "a2\n");
    write(r, "b.txt", "b2\n");
    stashes::save(&f.runner, r, Some("both"), false)
        .await
        .unwrap();
    let files = stashes::files(&f.runner, r, 0).await.unwrap();
    assert_eq!(files, vec!["a.txt".to_string(), "b.txt".to_string()]);
}
