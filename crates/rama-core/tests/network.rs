mod common;

use common::{git, repo_with_commit, write};
use rama_core::{migration, remotes, sync, ErrorKind};

#[tokio::test]
async fn clone_fetch_and_push_against_local_bare_remote() {
    let fx = repo_with_commit();
    let bare = fx.root.path().join("remote.git");
    git(
        fx.root.path(),
        &["init", "-q", "--bare", "-b", "main", bare.to_str().unwrap()],
    );
    remotes::add(&fx.runner, &fx.repo, "origin", bare.to_str().unwrap())
        .await
        .unwrap();
    sync::push(
        &fx.runner,
        &fx.repo,
        "origin",
        Some("refs/heads/main:refs/heads/main"),
        true,
        None,
        None,
        vec![],
    )
    .await
    .unwrap();

    let clone_parent = fx.root.path().join("clones");
    std::fs::create_dir_all(&clone_parent).unwrap();
    let cloned = sync::clone_repo(
        &fx.runner,
        bare.to_str().unwrap(),
        &clone_parent,
        "copy",
        sync::CloneOptions::default(),
    )
    .await
    .unwrap();
    assert_eq!(
        git(&cloned, &["rev-parse", "--abbrev-ref", "HEAD"]).trim(),
        "main"
    );
    // A fresh clone does not inherit the source repository's local author identity.
    git(&cloned, &["config", "user.name", "Test User"]);
    git(&cloned, &["config", "user.email", "test@example.com"]);

    write(&cloned, "new.txt", "from clone\n");
    git(&cloned, &["add", "new.txt"]);
    git(&cloned, &["commit", "-q", "-m", "from clone"]);
    sync::push(
        &fx.runner,
        &cloned,
        "origin",
        None,
        false,
        None,
        None,
        vec![],
    )
    .await
    .unwrap();

    sync::fetch(
        &fx.runner,
        &fx.repo,
        Some("origin"),
        true,
        None,
        None,
        vec![],
    )
    .await
    .unwrap();
    sync::pull(
        &fx.runner,
        &fx.repo,
        sync::PullOptions {
            strategy: sync::PullStrategy::FastForwardOnly,
            remote: None,
            branch: None,
            op_id: None,
            progress: None,
            env: vec![],
        },
    )
    .await
    .unwrap();
    assert!(fx.repo.join("new.txt").exists());
}

#[tokio::test]
async fn non_fast_forward_push_is_rejected_and_classified() {
    let fx = repo_with_commit();
    let bare = fx.root.path().join("remote.git");
    git(
        fx.root.path(),
        &["init", "-q", "--bare", "-b", "main", bare.to_str().unwrap()],
    );
    remotes::add(&fx.runner, &fx.repo, "origin", bare.to_str().unwrap())
        .await
        .unwrap();
    sync::push(
        &fx.runner,
        &fx.repo,
        "origin",
        Some("refs/heads/main:refs/heads/main"),
        false,
        None,
        None,
        vec![],
    )
    .await
    .unwrap();

    // Another clone pushes first, so the first repo is now behind.
    let other = fx.root.path().join("other");
    git(
        fx.root.path(),
        &[
            "clone",
            "-q",
            bare.to_str().unwrap(),
            other.to_str().unwrap(),
        ],
    );
    git(&other, &["config", "user.name", "Other"]);
    git(&other, &["config", "user.email", "o@example.com"]);
    write(&other, "o.txt", "o\n");
    git(&other, &["add", "o.txt"]);
    git(&other, &["commit", "-q", "-m", "other"]);
    git(&other, &["push", "-q", "origin", "main"]);

    write(&fx.repo, "mine.txt", "m\n");
    git(&fx.repo, &["add", "mine.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "mine"]);
    let err = sync::push(
        &fx.runner,
        &fx.repo,
        "origin",
        Some("refs/heads/main:refs/heads/main"),
        false,
        None,
        None,
        vec![],
    )
    .await
    .unwrap_err();
    assert_eq!(err.kind, ErrorKind::RemoteRejected);
}

#[tokio::test]
async fn clone_into_existing_folder_is_refused() {
    let fx = repo_with_commit();
    let dir = fx.root.path().join("exists");
    std::fs::create_dir_all(&dir).unwrap();
    let err = sync::clone_repo(
        &fx.runner,
        "/nonexistent/x.git",
        fx.root.path(),
        "exists",
        sync::CloneOptions::default(),
    )
    .await
    .unwrap_err();
    assert_eq!(err.kind, ErrorKind::InvalidInput);
}

#[tokio::test]
async fn migration_plans_configures_pushes_and_verifies() {
    let fx = repo_with_commit();
    git(
        &fx.repo,
        &["remote", "add", "origin", "https://example.com/old.git"],
    );
    git(&fx.repo, &["branch", "feature"]);
    git(&fx.repo, &["tag", "v0.1.0"]);

    // A local bare repository stands in for the new, empty GitHub repository.
    // No test contacts github.com.
    let destination = fx.root.path().join("github-stand-in.git");
    git(
        fx.root.path(),
        &[
            "init",
            "-q",
            "--bare",
            "-b",
            "main",
            destination.to_str().unwrap(),
        ],
    );
    let url = destination.to_str().unwrap().to_string();
    let strategy = migration::RemoteStrategy::RenameOrigin {
        backup_name: "old-origin".into(),
    };

    let plan_before = migration::plan(&fx.runner, &fx.repo, &url, &strategy, &[], vec![])
        .await
        .unwrap();
    assert!(
        plan_before.blockers.is_empty(),
        "empty destination has no blockers"
    );
    assert!(plan_before
        .refs
        .iter()
        .all(|r| r.action == migration::RefAction::Create));
    assert!(plan_before
        .refs
        .iter()
        .any(|r| r.name == "refs/tags/v0.1.0"));

    let remote = migration::configure_remote(&fx.runner, &fx.repo, &strategy, &url, true)
        .await
        .unwrap();
    assert_eq!(remote, "origin");
    assert!(git(&fx.repo, &["remote"]).contains("old-origin"));
    assert_eq!(
        git(
            &fx.repo,
            &["config", "--get", "inspector.previousurl-old-origin"]
        )
        .trim(),
        "https://example.com/old.git"
    );

    let plan = migration::plan(&fx.runner, &fx.repo, &url, &strategy, &[], vec![])
        .await
        .unwrap();
    let pushed = migration::push_refs(&fx.runner, &fx.repo, "origin", &plan, None, None, vec![])
        .await
        .unwrap();
    assert_eq!(pushed, plan.refs.len());

    let report = migration::verify(&fx.runner, &fx.repo, &plan, vec![])
        .await
        .unwrap();
    assert!(report.ok, "mismatches: {:?}", report.mismatches);
    assert_eq!(report.checked, plan.refs.len());
}

#[tokio::test]
async fn migration_blocks_when_destination_has_content() {
    let fx = repo_with_commit();
    let destination = fx.root.path().join("populated.git");
    git(
        fx.root.path(),
        &[
            "init",
            "-q",
            "--bare",
            "-b",
            "main",
            destination.to_str().unwrap(),
        ],
    );
    let seed = fx.root.path().join("seed");
    git(
        fx.root.path(),
        &[
            "clone",
            "-q",
            destination.to_str().unwrap(),
            seed.to_str().unwrap(),
        ],
    );
    write(&seed, "seed.txt", "x\n");
    git(&seed, &["add", "seed.txt"]);
    git(
        &seed,
        &[
            "-c",
            "user.name=s",
            "-c",
            "user.email=s@e",
            "commit",
            "-q",
            "-m",
            "seed",
        ],
    );
    git(&seed, &["push", "-q", "origin", "HEAD:main"]);

    let url = destination.to_str().unwrap().to_string();
    let plan = migration::plan(
        &fx.runner,
        &fx.repo,
        &url,
        &migration::RemoteStrategy::ReplaceOrigin,
        &[],
        vec![],
    )
    .await
    .unwrap();
    assert_eq!(plan.remote_ref_count, 1);
    assert!(
        !plan.blockers.is_empty(),
        "divergent destination must block the migration"
    );

    let err = migration::push_refs(&fx.runner, &fx.repo, "origin", &plan, None, None, vec![])
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::DivergedHistory);
}

#[test]
fn target_url_formats_https_and_ssh() {
    let https = migration::MigrationTarget {
        owner: "acme".into(),
        repo_name: "app".into(),
        use_ssh: false,
    };
    let ssh = migration::MigrationTarget {
        use_ssh: true,
        ..https.clone()
    };
    assert_eq!(
        migration::target_url(&https).unwrap(),
        "https://github.com/acme/app.git"
    );
    assert_eq!(
        migration::target_url(&ssh).unwrap(),
        "git@github.com:acme/app.git"
    );
}

#[tokio::test]
async fn unsafe_remote_helpers_are_rejected() {
    let fx = repo_with_commit();
    let err = remotes::add(&fx.runner, &fx.repo, "evil", "ext::sh -c id")
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::NotAllowed);
}
