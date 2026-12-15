mod common;

use common::{git, repo_with_commit, write};
use rama_core::status;

#[tokio::test]
async fn clean_repository_reports_clean_status() {
    let fx = repo_with_commit();
    let snap = status::snapshot(&fx.runner, &fx.repo).await.unwrap();
    assert!(snap.clean);
    assert_eq!(snap.branch.head.as_deref(), Some("main"));
}

#[tokio::test]
async fn unusual_filenames_survive_status_and_diff() {
    let fx = repo_with_commit();
    write(&fx.repo, "docs/my notes (final).md", "hello\n");
    write(&fx.repo, "caf\u{e9}.txt", "bonjour\n");
    let snap = status::snapshot(&fx.runner, &fx.repo).await.unwrap();
    let names: Vec<&str> = snap.untracked.iter().map(|e| e.path.as_str()).collect();
    assert!(names.contains(&"docs/my notes (final).md"));
    assert!(names.contains(&"caf\u{e9}.txt"));

    let files =
        rama_core::partial::diff_path(&fx.runner, &fx.repo, "docs/my notes (final).md", false)
            .await
            .unwrap();
    assert_eq!(files.len(), 1);
    assert!(files[0].is_new);
}

#[tokio::test]
async fn rename_is_detected_as_staged_rename() {
    let fx = repo_with_commit();
    git(&fx.repo, &["mv", "README.md", "GUIDE.md"]);
    let snap = status::snapshot(&fx.runner, &fx.repo).await.unwrap();
    let renamed = snap
        .staged
        .iter()
        .find(|e| e.path == "GUIDE.md")
        .expect("rename listed");
    assert_eq!(renamed.orig_path.as_deref(), Some("README.md"));
}

#[tokio::test]
async fn conflicted_merge_is_reported_and_in_progress() {
    let fx = repo_with_commit();
    git(&fx.repo, &["checkout", "-q", "-b", "other"]);
    write(&fx.repo, "README.md", "other\n");
    git(&fx.repo, &["commit", "-q", "-am", "other"]);
    git(&fx.repo, &["checkout", "-q", "main"]);
    write(&fx.repo, "README.md", "main\n");
    git(&fx.repo, &["commit", "-q", "-am", "main"]);
    let _ = std::process::Command::new("git")
        .current_dir(&fx.repo)
        .args(["merge", "other"])
        .output();

    let snap = status::snapshot(&fx.runner, &fx.repo).await.unwrap();
    assert_eq!(snap.conflicted.len(), 1);
    assert!(snap.in_progress.merge);
}
