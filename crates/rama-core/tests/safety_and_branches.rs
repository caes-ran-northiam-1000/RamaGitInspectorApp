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

#[tokio::test]
async fn remote_rename_and_prune_work_through_the_git_engine() {
    let fx = repo_with_commit();
    let bare = fx.root.path().join("remote.git");
    std::fs::create_dir_all(&bare).unwrap();
    git(&bare, &["init", "--bare", "-q"]);

    rama_core::remotes::add(&fx.runner, &fx.repo, "origin", bare.to_str().unwrap())
        .await
        .unwrap();
    rama_core::remotes::rename(&fx.runner, &fx.repo, "origin", "upstream")
        .await
        .unwrap();

    let remotes = rama_core::remotes::list(&fx.runner, &fx.repo)
        .await
        .unwrap();
    assert_eq!(remotes.len(), 1);
    assert_eq!(remotes[0].name, "upstream");
    assert_eq!(remotes[0].fetch_url, bare.to_string_lossy().to_string());

    rama_core::remotes::prune(&fx.runner, &fx.repo, "upstream")
        .await
        .unwrap();
}

#[tokio::test]
async fn tag_push_and_remote_delete_are_available() {
    let fx = repo_with_commit();
    let bare = fx.root.path().join("tags.git");
    std::fs::create_dir_all(&bare).unwrap();
    git(&bare, &["init", "--bare", "-q"]);
    rama_core::remotes::add(&fx.runner, &fx.repo, "origin", bare.to_str().unwrap())
        .await
        .unwrap();

    rama_core::tags::create(&fx.runner, &fx.repo, "release-1", None, Some("Release 1"))
        .await
        .unwrap();
    rama_core::tags::push(&fx.runner, &fx.repo, "origin", "release-1", vec![])
        .await
        .unwrap();
    assert!(git(&bare, &["show-ref", "--verify", "refs/tags/release-1"])
        .contains("refs/tags/release-1"));

    rama_core::tags::delete_remote(&fx.runner, &fx.repo, "origin", "release-1", vec![])
        .await
        .unwrap();
    let exists = std::process::Command::new("git")
        .current_dir(&bare)
        .args(["show-ref", "--verify", "refs/tags/release-1"])
        .output()
        .unwrap();
    assert!(!exists.status.success());
}

#[tokio::test]
async fn worktree_create_and_remove_are_available() {
    let fx = repo_with_commit();
    let path = fx.root.path().join("parallel-worktree");
    rama_core::worktrees::add(
        &fx.runner,
        &fx.repo,
        path.to_str().unwrap(),
        None,
        Some("parallel-work"),
    )
    .await
    .unwrap();

    let entries = rama_core::worktrees::list(&fx.runner, &fx.repo)
        .await
        .unwrap();
    assert_eq!(entries.len(), 2);
    let canonical_path = std::fs::canonicalize(&path).unwrap();
    assert!(
        entries.iter().any(|item| {
            std::fs::canonicalize(&item.path).ok().as_deref()
                == Some(canonical_path.as_path())
        }),
        "the worktree path reported by Git should resolve to the created directory"
    );

    rama_core::worktrees::remove(&fx.runner, &fx.repo, path.to_str().unwrap())
        .await
        .unwrap();
    assert_eq!(
        rama_core::worktrees::list(&fx.runner, &fx.repo)
            .await
            .unwrap()
            .len(),
        1
    );
}

#[tokio::test]
async fn repository_health_counts_git_state_and_flags_tracked_credentials() {
    let fx = repo_with_commit();
    write(&fx.repo, ".env", "SERVICE_TOKEN=not-a-real-secret\n");
    write(
        &fx.repo,
        "private.pem",
        "-----BEGIN OPENSSH PRIVATE KEY-----\nfake test material\n",
    );
    git(&fx.repo, &["add", ".env", "private.pem"]);
    git(
        &fx.repo,
        &["commit", "-q", "-m", "Add files for health scan"],
    );
    git(
        &fx.repo,
        &[
            "remote",
            "add",
            "insecure",
            "http://example.invalid/owner/repo.git",
        ],
    );

    let report = rama_core::health::inspect(&fx.runner, &fx.repo)
        .await
        .unwrap();
    assert!(report.commit_count >= 2);
    assert!(report.tracked_files >= 3);
    assert_eq!(report.local_branches, 1);
    assert_eq!(report.remote_count, 1);
    assert!(report.findings.iter().any(|finding| {
        finding.code == "tracked-sensitive-file" && finding.path.as_deref() == Some(".env")
    }));
    assert!(report.findings.iter().any(|finding| {
        finding.code == "tracked-sensitive-file" && finding.path.as_deref() == Some("private.pem")
    }));
    assert!(report
        .findings
        .iter()
        .any(|finding| finding.code == "insecure-http-remote"));
    assert!(report
        .findings
        .iter()
        .all(|finding| !finding.detail.contains("not-a-real-secret")));
}

#[tokio::test]
async fn repository_health_scans_staged_blob_even_when_working_file_is_cleaned() {
    let fx = repo_with_commit();
    write(&fx.repo, "src/token-example.txt", "no credential here\n");
    git(&fx.repo, &["add", "src/token-example.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "Add example file"]);

    write(
        &fx.repo,
        "src/token-example.txt",
        "const token = 'ghp_abcdefghijklmnopqrstuvwxyz123456';\n",
    );
    git(&fx.repo, &["add", "src/token-example.txt"]);
    write(
        &fx.repo,
        "src/token-example.txt",
        "working copy is clean again\n",
    );

    let report = rama_core::health::inspect(&fx.runner, &fx.repo)
        .await
        .unwrap();
    assert!(report.findings.iter().any(|finding| {
        finding.code == "staged-secret-pattern"
            && finding.path.as_deref() == Some("src/token-example.txt")
    }));
    assert!(report.findings.iter().all(|finding| {
        !finding
            .detail
            .contains("ghp_abcdefghijklmnopqrstuvwxyz123456")
    }));
}
