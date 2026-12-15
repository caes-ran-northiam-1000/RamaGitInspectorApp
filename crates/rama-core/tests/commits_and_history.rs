mod common;

use common::{git, repo_with_commit, write};
use rama_core::{commits, history, ErrorKind};

#[tokio::test]
async fn commit_reads_message_from_stdin_and_returns_new_head() {
    let fx = repo_with_commit();
    write(&fx.repo, "a.txt", "a\n");
    git(&fx.repo, &["add", "a.txt"]);
    let head = commits::create(&fx.runner, &fx.repo, "Add a; \"quoted\" $(not run)", false)
        .await
        .unwrap();
    assert_eq!(head.len(), 40);
    assert_eq!(
        git(&fx.repo, &["log", "-1", "--format=%s"]).trim(),
        "Add a; \"quoted\" $(not run)"
    );
}

#[tokio::test]
async fn log_and_commit_detail_report_changed_files() {
    let fx = repo_with_commit();
    write(&fx.repo, "dir with space/b file.txt", "b\n");
    git(&fx.repo, &["add", "."]);
    git(&fx.repo, &["commit", "-q", "-m", "Second"]);

    let commits_list = history::log(
        &fx.runner,
        &fx.repo,
        &history::LogOptions {
            limit: 10,
            ..Default::default()
        },
    )
    .await
    .unwrap();
    assert_eq!(commits_list.len(), 2);
    assert_eq!(commits_list[0].subject, "Second");

    let detail = history::commit_detail(&fx.runner, &fx.repo, &commits_list[0].sha)
        .await
        .unwrap();
    assert_eq!(detail.files.len(), 1);
    assert_eq!(detail.files[0].path, "dir with space/b file.txt");
    assert_eq!(detail.files[0].status, "A");
}

#[tokio::test]
async fn empty_repository_has_empty_history() {
    let root = tempfile::tempdir().unwrap();
    git(root.path(), &["init", "-q", "-b", "main"]);
    let (runner, _) = common::runner();
    let list = history::log(
        &runner,
        root.path(),
        &history::LogOptions {
            limit: 10,
            ..Default::default()
        },
    )
    .await
    .unwrap();
    assert!(list.is_empty());
}

#[tokio::test]
async fn flag_like_revisions_cannot_inject_options() {
    let fx = repo_with_commit();
    let err = history::commit_detail(&fx.runner, &fx.repo, "--output=/tmp/pwned")
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::InvalidInput);
}

#[tokio::test]
async fn failing_pre_commit_hook_is_classified_as_hook_failure() {
    let fx = repo_with_commit();
    let hook = fx.repo.join(".git/hooks/pre-commit");
    std::fs::write(
        &hook,
        "#!/bin/sh\necho 'lint failed: trailing spaces' >&2\nexit 1\n",
    )
    .unwrap();
    std::process::Command::new("chmod")
        .arg("+x")
        .arg(&hook)
        .status()
        .unwrap();
    write(&fx.repo, "c.txt", "c\n");
    git(&fx.repo, &["add", "c.txt"]);
    let err = commits::create(&fx.runner, &fx.repo, "Will fail", false)
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::HookFailed);
    assert!(err.details.unwrap().contains("lint failed"));
}
