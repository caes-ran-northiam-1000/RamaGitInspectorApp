mod common;

use common::{git, read, repo_with_commit, write};
use std::process::Command;

#[tokio::test]
async fn native_bisect_can_start_and_reset() {
    let fixture = repo_with_commit();
    let good = git(&fixture.repo, &["rev-parse", "HEAD"])
        .trim()
        .to_string();

    write(&fixture.repo, "middle.txt", "known good middle revision\n");
    git(&fixture.repo, &["add", "middle.txt"]);
    git(
        &fixture.repo,
        &["commit", "-q", "-m", "Known good middle revision"],
    );
    write(&fixture.repo, "regression.txt", "bad revision\n");
    git(&fixture.repo, &["add", "regression.txt"]);
    git(
        &fixture.repo,
        &["commit", "-q", "-m", "Introduce regression"],
    );

    let bad = git(&fixture.repo, &["rev-parse", "HEAD"])
        .trim()
        .to_string();

    rama_core::bisect::start(&fixture.runner, &fixture.repo, &bad, &good)
        .await
        .unwrap();
    let state = rama_core::bisect::status(&fixture.runner, &fixture.repo)
        .await
        .unwrap();
    assert!(state.active);
    assert!(state.current_commit.is_some());

    rama_core::bisect::reset(&fixture.runner, &fixture.repo)
        .await
        .unwrap();
    let state = rama_core::bisect::status(&fixture.runner, &fixture.repo)
        .await
        .unwrap();
    assert!(!state.active);
    assert_eq!(git(&fixture.repo, &["rev-parse", "HEAD"]).trim(), bad);
}

#[tokio::test]
async fn worktree_task_registry_is_shared_and_lifecycle_is_consistent() {
    let fixture = repo_with_commit();
    let task_parent = fixture.root.path().join("task-worktrees");
    std::fs::create_dir_all(&task_parent).unwrap();
    let destination = task_parent.join("task-one");
    let destination_string = destination.to_string_lossy().to_string();

    let task = rama_core::tasks::create(
        &fixture.runner,
        &fixture.repo,
        "First parallel task",
        "feature/first-task",
        &destination_string,
        Some("https://github.com/example/project/issues/7"),
    )
    .await
    .unwrap();
    assert_eq!(task.status, "active");

    let listed_from_linked_worktree = rama_core::tasks::list(&fixture.runner, &destination)
        .await
        .unwrap();
    assert_eq!(listed_from_linked_worktree.len(), 1);
    assert_eq!(listed_from_linked_worktree[0].id, task.id);

    let updated = rama_core::tasks::set_status(&fixture.runner, &destination, &task.id, "review")
        .await
        .unwrap();
    assert_eq!(updated.status, "review");

    rama_core::tasks::remove(&fixture.runner, &fixture.repo, &task.id)
        .await
        .unwrap();
    assert!(!destination.exists());
    assert!(rama_core::tasks::list(&fixture.runner, &fixture.repo)
        .await
        .unwrap()
        .is_empty());
}

#[tokio::test]
async fn choosing_base_restores_and_stages_the_common_ancestor_version() {
    let fixture = repo_with_commit();

    write(&fixture.repo, "merge.txt", "common ancestor\n");
    git(&fixture.repo, &["add", "merge.txt"]);
    git(
        &fixture.repo,
        &["commit", "-q", "-m", "Add common ancestor file"],
    );

    git(
        &fixture.repo,
        &["checkout", "-q", "-b", "feature/base-version"],
    );
    write(&fixture.repo, "merge.txt", "feature version\n");
    git(&fixture.repo, &["add", "merge.txt"]);
    git(&fixture.repo, &["commit", "-q", "-m", "Feature version"]);

    git(&fixture.repo, &["checkout", "-q", "main"]);
    write(&fixture.repo, "merge.txt", "main version\n");
    git(&fixture.repo, &["add", "merge.txt"]);
    git(&fixture.repo, &["commit", "-q", "-m", "Main version"]);

    let merge = Command::new("git")
        .current_dir(&fixture.repo)
        .args(["merge", "--no-edit", "feature/base-version"])
        .output()
        .unwrap();
    assert!(
        !merge.status.success(),
        "the fixture must create a merge conflict"
    );

    rama_core::conflicts::take_side(&fixture.runner, &fixture.repo, "merge.txt", "base")
        .await
        .unwrap();

    assert_eq!(read(&fixture.repo, "merge.txt"), "common ancestor\n");
    assert_eq!(
        git(&fixture.repo, &["show", ":merge.txt"]),
        "common ancestor\n"
    );
    let status = git(&fixture.repo, &["status", "--porcelain"]);
    assert!(
        status.starts_with("M "),
        "base version must be staged: {status}"
    );
    assert!(
        !status.contains("UU"),
        "the conflict must be resolved: {status}"
    );
}
