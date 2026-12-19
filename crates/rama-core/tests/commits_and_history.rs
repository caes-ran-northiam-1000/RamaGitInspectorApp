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


#[tokio::test]
async fn file_history_blame_and_reference_comparison_are_available() {
    let fx = repo_with_commit();
    write(&fx.repo, "README.md", "# Test\nSecond line\n");
    git(&fx.repo, &["add", "README.md"]);
    git(&fx.repo, &["commit", "-q", "-m", "Update readme"]);

    let file_commits =
        rama_core::history::file_history(&fx.runner, &fx.repo, "README.md", 50, 0)
            .await
            .unwrap();
    assert_eq!(file_commits.len(), 2);
    assert_eq!(file_commits[0].subject, "Update readme");

    let blame = rama_core::history::file_blame(&fx.runner, &fx.repo, "README.md")
        .await
        .unwrap();
    assert_eq!(blame.len(), 2);
    assert_eq!(blame[0].line_number, 1);
    assert_eq!(blame[0].content, "# Test");
    assert_eq!(blame[1].summary, "Update readme");

    let initial = file_commits[0].sha.clone();
    git(&fx.repo, &["branch", "snapshot", initial.as_str()]);
    write(&fx.repo, "README.md", "# Test\nSecond line\nThird line\n");
    git(&fx.repo, &["add", "README.md"]);
    git(&fx.repo, &["commit", "-q", "-m", "Add third line"]);

    let comparison =
        rama_core::history::compare_refs(&fx.runner, &fx.repo, "snapshot", "HEAD")
            .await
            .unwrap();
    assert_eq!(comparison.left_only, 0);
    assert_eq!(comparison.right_only, 1);
    assert_eq!(comparison.files.len(), 1);
    assert_eq!(comparison.files[0].path, "README.md");
    assert!(comparison.merge_base.is_some());
}

#[tokio::test]
async fn ordered_multi_commit_cherry_pick_resolves_refs_before_mutation() {
    let fx = repo_with_commit();
    git(&fx.repo, &["branch", "target"]);
    write(&fx.repo, "one.txt", "one\n");
    git(&fx.repo, &["add", "one.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "First queued change"]);
    let first = git(&fx.repo, &["rev-parse", "HEAD"]);

    write(&fx.repo, "two.txt", "two\n");
    git(&fx.repo, &["add", "two.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "Second queued change"]);
    let second = git(&fx.repo, &["rev-parse", "HEAD"]);

    git(&fx.repo, &["switch", "target"]);
    rama_core::commits::cherry_pick_many(
        &fx.runner,
        &fx.repo,
        &[first.trim().to_string(), second.trim().to_string()],
    )
    .await
    .unwrap();

    let subjects = git(&fx.repo, &["log", "-2", "--format=%s"]);
    assert_eq!(
        subjects.lines().collect::<Vec<_>>(),
        vec!["Second queued change", "First queued change"]
    );
    assert_eq!(
        std::fs::read_to_string(fx.repo.join("one.txt")).unwrap(),
        "one\n"
    );
    assert_eq!(
        std::fs::read_to_string(fx.repo.join("two.txt")).unwrap(),
        "two\n"
    );
}

#[tokio::test]
async fn history_filters_combine_message_author_path_and_changed_content() {
    let fx = repo_with_commit();
    write(&fx.repo, "README.md", "# Test\nneedle value\n");
    git(&fx.repo, &["add", "README.md"]);
    git(&fx.repo, &["commit", "-q", "-m", "Add needle content"]);

    let filtered = rama_core::history::log(
        &fx.runner,
        &fx.repo,
        &rama_core::history::LogOptions {
            limit: 20,
            grep: Some("needle".into()),
            author: Some("Test User".into()),
            path: Some("README.md".into()),
            pickaxe: Some("needle".into()),
            since: Some("2024-01-01".into()),
            until: Some("2024-01-01".into()),
            ..Default::default()
        },
    )
    .await
    .unwrap();

    assert_eq!(filtered.len(), 1);
    assert_eq!(filtered[0].subject, "Add needle content");
}
