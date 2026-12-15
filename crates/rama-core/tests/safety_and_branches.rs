mod common;

use common::{git, repo_with_commit, write};
use rama_core::{branches, safety, ErrorKind};

#[tokio::test]
async fn deleting_a_branch_leaves_a_restorable_backup() {
    let fx = repo_with_commit();
    git(&fx.repo, &["branch", "feature"]);
    let backup = branches::delete(&fx.runner, &fx.repo, "feature", true)
        .await
        .unwrap();
    assert!(backup.starts_with("refs/inspector/backups/"));
    assert!(!git(&fx.repo, &["branch", "--list", "feature"]).contains("feature"));

    let listed = safety::list_backups(&fx.runner, &fx.repo).await.unwrap();
    assert_eq!(listed.len(), 1);
    safety::restore_backup(&fx.runner, &fx.repo, &backup, "feature-restored")
        .await
        .unwrap();
    assert!(git(&fx.repo, &["branch", "--list", "feature-restored"]).contains("feature-restored"));
}

#[tokio::test]
async fn backups_are_hidden_from_branch_listing() {
    let fx = repo_with_commit();
    git(&fx.repo, &["branch", "temp"]);
    branches::delete(&fx.runner, &fx.repo, "temp", true)
        .await
        .unwrap();
    let names: Vec<String> = branches::list(&fx.runner, &fx.repo)
        .await
        .unwrap()
        .into_iter()
        .map(|b| b.name)
        .collect();
    assert_eq!(names, vec!["main".to_string()]);
}

#[tokio::test]
async fn dirty_tree_blocking_checkout_is_reported_as_dirty_tree() {
    let fx = repo_with_commit();
    git(&fx.repo, &["checkout", "-q", "-b", "other"]);
    write(&fx.repo, "shared.txt", "from other\n");
    git(&fx.repo, &["add", "shared.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "shared on other"]);
    git(&fx.repo, &["checkout", "-q", "main"]);
    write(&fx.repo, "shared.txt", "local uncommitted\n");
    git(&fx.repo, &["add", "shared.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "shared on main"]);
    write(&fx.repo, "shared.txt", "uncommitted again\n");

    let err = branches::checkout(&fx.runner, &fx.repo, "other", false)
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::DirtyTree);
    assert!(!err.suggested_actions.is_empty());
}

#[tokio::test]
async fn invalid_branch_names_are_rejected_by_git_rules() {
    let fx = repo_with_commit();
    assert!(
        branches::create(&fx.runner, &fx.repo, "bad..name", None, false)
            .await
            .is_err()
    );
    assert!(branches::create(&fx.runner, &fx.repo, "-flag", None, false)
        .await
        .is_err());
    assert!(
        branches::create(&fx.runner, &fx.repo, "good/name", None, false)
            .await
            .is_ok()
    );
}

#[tokio::test]
async fn stash_drop_is_backed_up() {
    let fx = repo_with_commit();
    write(&fx.repo, "README.md", "stashed\n");
    rama_core::stashes::save(&fx.runner, &fx.repo, Some("wip"), false)
        .await
        .unwrap();
    let backup = rama_core::stashes::drop(&fx.runner, &fx.repo, 0)
        .await
        .unwrap();
    assert!(backup.contains("stash-0"));
    assert!(rama_core::stashes::list(&fx.runner, &fx.repo)
        .await
        .unwrap()
        .is_empty());
}
