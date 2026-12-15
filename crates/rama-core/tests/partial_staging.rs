mod common;

use common::{git, read, repo_with_commit, write};
use rama_core::{partial, status};

/// A file with two well-separated edits, producing two hunks.
fn two_hunk_file() -> (String, String) {
    let original: Vec<String> = (1..=30).map(|i| format!("line {i}")).collect();
    let mut changed = original.clone();
    changed[1] = "LINE 2 CHANGED".into();
    changed[27] = "LINE 28 CHANGED".into();
    let as_text = |v: &Vec<String>| v.iter().map(|l| format!("{l}\n")).collect::<String>();
    (as_text(&original), as_text(&changed))
}

#[tokio::test]
async fn stages_only_the_selected_hunk() {
    let fx = repo_with_commit();
    let (original, changed) = two_hunk_file();
    write(&fx.repo, "big.txt", &original);
    git(&fx.repo, &["add", "big.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "add big"]);
    write(&fx.repo, "big.txt", &changed);

    let diffs = partial::diff_path(&fx.runner, &fx.repo, "big.txt", false)
        .await
        .unwrap();
    assert_eq!(
        diffs[0].hunks.len(),
        2,
        "two separated edits make two hunks"
    );

    partial::stage_hunks(&fx.runner, &fx.repo, "big.txt", &[0], false)
        .await
        .unwrap();

    let staged = git(&fx.repo, &["diff", "--cached", "--", "big.txt"]);
    assert!(staged.contains("+LINE 2 CHANGED"));
    assert!(
        !staged.contains("+LINE 28 CHANGED"),
        "second hunk must stay unstaged"
    );

    let snap = status::snapshot(&fx.runner, &fx.repo).await.unwrap();
    assert!(snap.staged.iter().any(|e| e.path == "big.txt"));
    assert!(snap.unstaged.iter().any(|e| e.path == "big.txt"));
    assert_eq!(
        read(&fx.repo, "big.txt"),
        changed,
        "working tree is never rewritten"
    );
}

#[tokio::test]
async fn unstaging_a_hunk_restores_the_index() {
    let fx = repo_with_commit();
    let (original, changed) = two_hunk_file();
    write(&fx.repo, "big.txt", &original);
    git(&fx.repo, &["add", "big.txt"]);
    git(&fx.repo, &["commit", "-q", "-m", "add big"]);
    write(&fx.repo, "big.txt", &changed);
    partial::stage_hunks(&fx.runner, &fx.repo, "big.txt", &[0, 1], false)
        .await
        .unwrap();

    partial::stage_hunks(&fx.runner, &fx.repo, "big.txt", &[1], true)
        .await
        .unwrap();
    let still_staged = git(&fx.repo, &["diff", "--cached", "--", "big.txt"]);
    assert!(still_staged.contains("+LINE 2 CHANGED"));
    assert!(!still_staged.contains("+LINE 28 CHANGED"));
}

#[tokio::test]
async fn empty_selection_is_rejected_without_touching_index() {
    let fx = repo_with_commit();
    write(&fx.repo, "README.md", "changed\n");
    let err = partial::stage_hunks(&fx.runner, &fx.repo, "README.md", &[], false)
        .await
        .unwrap_err();
    assert_eq!(err.kind, rama_core::ErrorKind::InvalidInput);
    assert!(git(&fx.repo, &["diff", "--cached", "--name-only"])
        .trim()
        .is_empty());
}
