mod common;

use common::{git, read, repo_with_commit, write};
use rama_core::conflicts;
use rama_core::lfs;
use rama_core::rebase::{self, TodoAction, TodoStep};
use rama_core::stashes;
use rama_core::submodules::{self, SubmoduleState};
use rama_core::sync;
use rama_core::ErrorKind;
use std::path::Path;

fn head_subjects(repo: &Path) -> Vec<String> {
    git(repo, &["log", "--format=%s"])
        .lines()
        .map(str::to_string)
        .collect()
}

fn sha(repo: &Path, rev: &str) -> String {
    git(repo, &["rev-parse", rev]).trim().to_string()
}

#[tokio::test]
async fn conflict_sides_are_read_and_resolution_is_guarded() {
    let f = repo_with_commit();
    let r = &f.repo;
    git(r, &["checkout", "-q", "-b", "topic"]);
    write(r, "note.txt", "topic line\n");
    git(r, &["add", "note.txt"]);
    git(r, &["commit", "-q", "-m", "topic note"]);
    git(r, &["checkout", "-q", "main"]);
    write(r, "note.txt", "main line\n");
    git(r, &["add", "note.txt"]);
    git(r, &["commit", "-q", "-m", "main note"]);
    let merge = git_status(r, &["merge", "topic"]);
    assert!(!merge, "merge should conflict");

    let listed = conflicts::list(&f.runner, r).await.unwrap();
    assert_eq!(listed, vec!["note.txt".to_string()]);

    let sides = conflicts::sides(&f.runner, r, "note.txt").await.unwrap();
    assert_eq!(sides.ours.as_deref(), Some("main line\n"));
    assert_eq!(sides.theirs.as_deref(), Some("topic line\n"));
    assert!(sides.has_markers);

    // Refused while markers remain, unless forced.
    let err = conflicts::mark_resolved(&f.runner, r, "note.txt", false)
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Conflict);

    conflicts::take_side(&f.runner, r, "note.txt", "theirs")
        .await
        .unwrap();
    assert_eq!(read(r, "note.txt"), "topic line\n");
    assert!(conflicts::list(&f.runner, r).await.unwrap().is_empty());
}

fn git_status(repo: &Path, args: &[&str]) -> bool {
    std::process::Command::new("git")
        .current_dir(repo)
        .args(args)
        .status()
        .unwrap()
        .success()
}

#[tokio::test]
async fn sides_rejects_paths_outside_the_repo() {
    let f = repo_with_commit();
    let err = conflicts::sides(&f.runner, &f.repo, "../secret")
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::InvalidInput);
}

#[tokio::test]
async fn interactive_rebase_reorders_and_squashes() {
    let f = repo_with_commit();
    let r = &f.repo;
    let base = sha(r, "HEAD");
    write(r, "a.txt", "a\n");
    git(r, &["add", "a.txt"]);
    git(r, &["commit", "-q", "-m", "add a"]);
    write(r, "b.txt", "b\n");
    git(r, &["add", "b.txt"]);
    git(r, &["commit", "-q", "-m", "add b"]);
    write(r, "c.txt", "c\n");
    git(r, &["add", "c.txt"]);
    git(r, &["commit", "-q", "-m", "add c"]);

    let a = sha(r, "HEAD~2");
    let b = sha(r, "HEAD~1");
    let c = sha(r, "HEAD");

    // Reorder: c first, then a, then b squashed into a.
    let steps = vec![
        TodoStep {
            sha: c.clone(),
            subject: "add c".into(),
            action: TodoAction::Pick,
        },
        TodoStep {
            sha: a.clone(),
            subject: "add a".into(),
            action: TodoAction::Pick,
        },
        TodoStep {
            sha: b.clone(),
            subject: "add b".into(),
            action: TodoAction::Fixup,
        },
    ];
    rebase::run_interactive(&f.runner, r, &base, &steps)
        .await
        .unwrap();

    let subjects = head_subjects(r);
    assert_eq!(subjects, vec!["add a", "add c", "Initial commit"]);
    assert!(Path::new(&r.join("a.txt")).exists() && Path::new(&r.join("b.txt")).exists());
}

#[tokio::test]
async fn interactive_rebase_drop_removes_a_commit() {
    let f = repo_with_commit();
    let r = &f.repo;
    let base = sha(r, "HEAD");
    write(r, "x.txt", "x\n");
    git(r, &["add", "x.txt"]);
    git(r, &["commit", "-q", "-m", "keep"]);
    write(r, "y.txt", "y\n");
    git(r, &["add", "y.txt"]);
    git(r, &["commit", "-q", "-m", "drop me"]);
    let keep = sha(r, "HEAD~1");
    let drop = sha(r, "HEAD");
    let steps = vec![
        TodoStep {
            sha: keep,
            subject: "keep".into(),
            action: TodoAction::Pick,
        },
        TodoStep {
            sha: drop,
            subject: "drop me".into(),
            action: TodoAction::Drop,
        },
    ];
    rebase::run_interactive(&f.runner, r, &base, &steps)
        .await
        .unwrap();
    assert_eq!(head_subjects(r), vec!["keep", "Initial commit"]);
    assert!(!r.join("y.txt").exists());
}

#[tokio::test]
async fn force_with_lease_overwrites_only_when_expectation_matches() {
    let f = repo_with_commit();
    let root = f.root.path();
    let bare = root.join("remote.git");
    git(
        root,
        &["init", "-q", "--bare", "-b", "main", bare.to_str().unwrap()],
    );
    let r = &f.repo;
    git(r, &["remote", "add", "origin", bare.to_str().unwrap()]);
    git(r, &["push", "-q", "origin", "main"]);
    let first = sha(r, "HEAD");

    // A second clone moves the remote forward.
    let other = root.join("other");
    git(
        root,
        &[
            "clone",
            "-q",
            bare.to_str().unwrap(),
            other.to_str().unwrap(),
        ],
    );
    git(&other, &["config", "user.name", "Other"]);
    git(&other, &["config", "user.email", "o@example.com"]);
    write(&other, "remote-change.txt", "from other\n");
    git(&other, &["add", "remote-change.txt"]);
    git(&other, &["commit", "-q", "-m", "remote change"]);
    git(&other, &["push", "-q", "origin", "main"]);

    // Our repo still believes the remote is at `first`; the lease must refuse.
    write(r, "mine.txt", "mine\n");
    git(r, &["add", "mine.txt"]);
    git(r, &["commit", "-q", "-m", "mine"]);
    let stale = sync::push_force_with_lease(
        &f.runner,
        r,
        "origin",
        "main",
        "main",
        &first,
        None,
        None,
        vec![],
    )
    .await;
    assert!(stale.is_err(), "stale lease must be refused");
    assert!(git(&bare, &["rev-parse", "main"]).trim() != sha(r, "HEAD"));

    // Fetch the real remote tip, then the lease matches and the push goes through.
    git(r, &["fetch", "-q", "origin"]);
    let tip = sha(r, "origin/main");
    let backup = sync::push_force_with_lease(
        &f.runner,
        r,
        "origin",
        "main",
        "main",
        &tip,
        None,
        None,
        vec![],
    )
    .await
    .unwrap();
    assert_eq!(git(&bare, &["rev-parse", "main"]).trim(), sha(r, "HEAD"));
    // The overwritten remote tip is preserved in a backup ref.
    assert_eq!(git(r, &["rev-parse", &backup]).trim(), tip);
}

#[tokio::test]
async fn force_with_lease_refuses_unknown_expectation() {
    let f = repo_with_commit();
    let err = sync::push_force_with_lease(
        &f.runner,
        &f.repo,
        "origin",
        "main",
        "main",
        "0123456789012345678901234567890123456789",
        None,
        None,
        vec![],
    )
    .await
    .unwrap_err();
    assert_eq!(err.kind, ErrorKind::DivergedHistory);
}

#[tokio::test]
async fn stash_selected_paths_only() {
    let f = repo_with_commit();
    let r = &f.repo;
    write(r, "one.txt", "1\n");
    write(r, "two.txt", "2\n");
    git(r, &["add", "one.txt", "two.txt"]);
    git(r, &["commit", "-q", "-m", "two files"]);
    write(r, "one.txt", "1 changed\n");
    write(r, "two.txt", "2 changed\n");
    stashes::save_paths(&f.runner, r, Some("only one"), &["one.txt".to_string()])
        .await
        .unwrap();
    assert_eq!(read(r, "one.txt"), "1\n");
    assert_eq!(read(r, "two.txt"), "2 changed\n");
    let entries = stashes::list(&f.runner, r).await.unwrap();
    assert_eq!(entries.len(), 1);
}

#[tokio::test]
async fn stash_paths_rejects_empty_and_escaping_input() {
    let f = repo_with_commit();
    assert!(stashes::save_paths(&f.runner, &f.repo, None, &[])
        .await
        .is_err());
    assert!(
        stashes::save_paths(&f.runner, &f.repo, None, &["../x".to_string()])
            .await
            .is_err()
    );
}

#[tokio::test]
async fn partial_hunk_stash_preserves_the_index_and_unselected_hunks() {
    let f = repo_with_commit();
    let r = &f.repo;
    let base = (1..=20)
        .map(|number| format!("line{number:02}"))
        .collect::<Vec<_>>()
        .join("\n")
        + "\n";
    write(r, "work.txt", &base);
    git(r, &["add", "work.txt"]);
    git(r, &["commit", "-q", "-m", "twenty lines"]);

    // Preserve a pre-existing staged edit.
    let staged = base.replace("line02", "STAGED02");
    write(r, "work.txt", &staged);
    git(r, &["add", "work.txt"]);

    // Two unstaged hunks remain separate with the engine's -U3 diff settings.
    let working = staged
        .replace("line01", "WORK01")
        .replace("line16", "WORK16");
    write(r, "work.txt", &working);
    let diffs = rama_core::partial::diff_path(&f.runner, r, "work.txt", false)
        .await
        .unwrap();
    assert_eq!(diffs[0].hunks.len(), 2);

    let stash_oid = stashes::save_hunks(&f.runner, r, "work.txt", &[0], Some("first hunk"))
        .await
        .unwrap();

    let staged_diff = git(r, &["diff", "--cached", "--", "work.txt"]);
    assert!(
        staged_diff.contains("+STAGED02"),
        "staged diff: {staged_diff}"
    );
    let working_diff = git(r, &["diff", "--", "work.txt"]);
    assert!(
        working_diff.contains("+WORK16"),
        "working diff: {working_diff}"
    );
    assert!(
        !working_diff.contains("+WORK01"),
        "selected hunk remained: {working_diff}"
    );
    assert!(read(r, "work.txt").starts_with("line01\nSTAGED02\n"));

    let stash_patch = git(r, &["stash", "show", "-p", &stash_oid]);
    assert!(
        stash_patch.contains("+WORK01"),
        "stash patch: {stash_patch}"
    );
    assert!(
        !stash_patch.contains("+WORK16"),
        "unselected hunk leaked: {stash_patch}"
    );

    // Applying the saved object with --index restores staged and unstaged
    // changes to their original layers, without restoring the other hunk.
    git(r, &["reset", "--hard", "HEAD"]);
    git(r, &["stash", "apply", "--index", &stash_oid]);
    let restored_staged = git(r, &["diff", "--cached", "--", "work.txt"]);
    let restored_working = git(r, &["diff", "--", "work.txt"]);
    assert!(
        restored_staged.contains("+STAGED02"),
        "restored index: {restored_staged}"
    );
    assert!(!restored_staged.contains("WORK01"));
    assert!(
        restored_working.contains("+WORK01"),
        "restored working tree: {restored_working}"
    );
    assert!(!restored_working.contains("WORK16"));
}

#[tokio::test]
async fn partial_hunk_stash_supports_a_new_file_and_rejects_invalid_selection() {
    let f = repo_with_commit();
    let r = &f.repo;
    assert!(stashes::save_hunks(&f.runner, r, "README.md", &[], None)
        .await
        .is_err());
    assert!(stashes::save_hunks(&f.runner, r, "../escape", &[0], None)
        .await
        .is_err());

    let contents = (1..=12)
        .map(|number| format!("new{number:02}"))
        .collect::<Vec<_>>()
        .join("\n")
        + "\n";
    write(r, "new-file.txt", &contents);
    let diffs = rama_core::partial::diff_path(&f.runner, r, "new-file.txt", false)
        .await
        .unwrap();
    assert_eq!(diffs.len(), 1);
    assert!(diffs[0].is_new);

    let stash_oid = stashes::save_hunks(&f.runner, r, "new-file.txt", &[0], None)
        .await
        .unwrap();
    assert!(!r.join("new-file.txt").exists());

    git(r, &["stash", "apply", "--index", &stash_oid]);
    assert_eq!(read(r, "new-file.txt"), contents);
    assert!(git(r, &["diff", "--cached", "--", "new-file.txt"]).contains("new-file.txt"));
}

#[tokio::test]
async fn submodule_status_reports_an_initialised_submodule() {
    let f = repo_with_commit();
    let root = f.root.path();
    let lib = root.join("lib");
    std::fs::create_dir_all(&lib).unwrap();
    git(&lib, &["init", "-q", "-b", "main"]);
    git(&lib, &["config", "user.name", "Lib"]);
    git(&lib, &["config", "user.email", "lib@example.com"]);
    write(&lib, "lib.txt", "lib\n");
    git(&lib, &["add", "lib.txt"]);
    git(&lib, &["commit", "-q", "-m", "lib"]);
    let r = &f.repo;
    git(
        r,
        &[
            "-c",
            "protocol.file.allow=always",
            "submodule",
            "add",
            "-q",
            lib.to_str().unwrap(),
            "vendor/lib",
        ],
    );
    git(r, &["commit", "-q", "-m", "add submodule"]);

    let entries = submodules::list(&f.runner, r).await.unwrap();
    assert_eq!(entries.len(), 1);
    assert_eq!(entries[0].path, "vendor/lib");
    assert_eq!(entries[0].state, SubmoduleState::Clean);
}

#[tokio::test]
async fn lfs_status_finds_patterns_even_when_lfs_is_missing_or_present() {
    let f = repo_with_commit();
    write(
        &f.repo,
        ".gitattributes",
        "*.psd filter=lfs diff=lfs merge=lfs -text\n",
    );
    let status = lfs::status(&f.runner, &f.repo).await.unwrap();
    assert_eq!(status.patterns, vec!["*.psd".to_string()]);
    if !status.installed {
        assert!(status.tracked_files.is_none());
    }
}

#[tokio::test]
async fn line_level_staging_stages_only_the_chosen_change() {
    let f = repo_with_commit();
    let r = &f.repo;
    write(r, "lines.txt", "one\ntwo\nthree\nfour\nfive\nsix\n");
    git(r, &["add", "lines.txt"]);
    git(r, &["commit", "-q", "-m", "lines"]);
    // Two edits close enough to share one hunk.
    write(r, "lines.txt", "one\nTWO\nthree\nfour\nFIVE\nsix\n");

    let diffs = rama_core::partial::diff_path(&f.runner, r, "lines.txt", false)
        .await
        .unwrap();
    let hunk = &diffs[0].hunks[0];
    // Select only the "two" -> "TWO" pair (remove then add), leaving "five" alone.
    let two_remove = hunk.lines.iter().position(|l| l.text == "two").unwrap();
    let two_add = hunk.lines.iter().position(|l| l.text == "TWO").unwrap();
    rama_core::partial::stage_lines(&f.runner, r, "lines.txt", 0, &[two_remove, two_add], false)
        .await
        .unwrap();

    let staged = git(r, &["diff", "--cached", "--", "lines.txt"]);
    assert!(staged.contains("+TWO"), "staged: {staged}");
    assert!(
        !staged.contains("FIVE"),
        "unselected line leaked into the index: {staged}"
    );
    // The working tree keeps both edits.
    assert_eq!(read(r, "lines.txt"), "one\nTWO\nthree\nfour\nFIVE\nsix\n");
}

#[tokio::test]
async fn line_level_rejects_context_lines_and_empty_selection() {
    let f = repo_with_commit();
    let r = &f.repo;
    write(r, "ctx.txt", "a\nb\nc\n");
    git(r, &["add", "ctx.txt"]);
    git(r, &["commit", "-q", "-m", "ctx"]);
    write(r, "ctx.txt", "a\nB\nc\n");
    let diffs = rama_core::partial::diff_path(&f.runner, r, "ctx.txt", false)
        .await
        .unwrap();
    let hunk = &diffs[0].hunks[0];
    let context = hunk.lines.iter().position(|l| l.text == "a").unwrap();
    assert!(rama_core::partial::build_line_patch(&diffs[0], 0, &[context]).is_err());
    assert!(rama_core::partial::build_line_patch(&diffs[0], 0, &[]).is_err());
}

#[tokio::test]
async fn partial_stash_apply_restores_only_chosen_files_and_keeps_the_stash() {
    let f = repo_with_commit();
    let r = &f.repo;
    write(r, "one.txt", "1\n");
    write(r, "two.txt", "2\n");
    git(r, &["add", "one.txt", "two.txt"]);
    git(r, &["commit", "-q", "-m", "two files"]);
    write(r, "one.txt", "1 changed\n");
    write(r, "two.txt", "2 changed\n");
    stashes::save(&f.runner, r, Some("both"), false)
        .await
        .unwrap();
    assert_eq!(read(r, "one.txt"), "1\n");

    stashes::apply_paths(&f.runner, r, 0, &["one.txt".to_string()])
        .await
        .unwrap();
    assert_eq!(read(r, "one.txt"), "1 changed\n");
    assert_eq!(read(r, "two.txt"), "2\n");
    assert_eq!(
        stashes::list(&f.runner, r).await.unwrap().len(),
        1,
        "stash must be kept"
    );
}

#[tokio::test]
async fn conflict_editor_writes_and_stages_only_marker_free_resolution() {
    let fx = repo_with_commit();
    let root = &fx.repo;
    git(root, &["checkout", "-q", "-b", "topic"]);
    write(root, "note.txt", "topic version\n");
    git(root, &["add", "note.txt"]);
    git(root, &["commit", "-q", "-m", "topic change"]);
    git(root, &["checkout", "-q", "main"]);
    write(root, "note.txt", "main version\n");
    git(root, &["add", "note.txt"]);
    git(root, &["commit", "-q", "-m", "main change"]);
    let merged = git_status(root, &["merge", "topic"]);
    assert!(!merged);

    let marker_text = read(root, "note.txt");
    assert!(conflicts::contains_markers(&marker_text));
    let err = conflicts::save_resolution(&fx.runner, root, "note.txt", &marker_text)
        .await
        .unwrap_err();
    assert_eq!(err.kind, ErrorKind::Conflict);
    assert_eq!(read(root, "note.txt"), marker_text);

    conflicts::save_resolution(&fx.runner, root, "note.txt", "combined result\n")
        .await
        .unwrap();
    assert_eq!(read(root, "note.txt"), "combined result\n");
    assert!(conflicts::list(&fx.runner, root).await.unwrap().is_empty());
    assert!(git(root, &["diff", "--cached", "--", "note.txt"]).contains("+combined result"));
}
