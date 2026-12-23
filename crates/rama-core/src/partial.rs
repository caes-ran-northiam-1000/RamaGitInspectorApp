//! Partial (hunk-level) staging and unstaging, plus per-file diffs.
//!
//! Pipeline:
//! 1. `diff_path` runs `git diff` with the same arguments the UI used, so hunk
//!    indices match what the user selected.
//! 2. `build_patch` concatenates the file header with the selected hunks'
//!    exact raw text.
//! 3. `git apply --cached --recount` applies the patch to the index. Unstaging
//!    uses `--reverse` against the staged diff.
//! 4. The caller refreshes status from the CLI, never from memory.
//!
//! Line-level staging (`build_line_patch`, `stage_lines`) keeps only the selected
//! add or remove lines of one hunk. Hunks with "\ No newline" markers are refused.

use crate::diff::{parse_unified, FileDiff, LineKind};
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::{GitRunner, RunOptions};
use std::path::Path;

pub const DIFF_ARGS: [&str; 4] = ["diff", "--no-color", "--no-ext-diff", "-U3"];

/// Builds a patch containing only the hunks at `selected` indices, in file order.
pub fn build_patch(file: &FileDiff, selected: &[usize]) -> CoreResult<String> {
    if file.is_binary {
        return Err(CoreError::invalid(
            "Binary files cannot be staged by hunk. Stage the whole file instead.",
        ));
    }
    if file.hunks.is_empty() {
        return Err(CoreError::invalid("This file has no hunks to stage."));
    }
    let mut indices: Vec<usize> = selected.to_vec();
    indices.sort_unstable();
    indices.dedup();
    if indices.is_empty() {
        return Err(CoreError::invalid("Select at least one hunk."));
    }
    if let Some(bad) = indices.iter().find(|i| **i >= file.hunks.len()) {
        return Err(CoreError::invalid(format!(
            "Hunk {bad} does not exist in this diff."
        )));
    }

    let mut patch = file.header.clone();
    for i in indices {
        patch.push_str(&file.hunks[i].raw);
    }
    Ok(patch)
}

/// Returns the diff for one path. Set `staged` to diff the index against HEAD.
/// Untracked files are shown as additions against `/dev/null`.
pub async fn diff_path(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    staged: bool,
) -> CoreResult<Vec<FileDiff>> {
    validate_repo_path(path)?;
    let mut args: Vec<&str> = DIFF_ARGS.to_vec();
    if staged {
        args.push("--cached");
    }
    args.push("--");
    args.push(path);
    let out = runner.run(repo, &args).await?;
    if !out.stdout.is_empty() || staged {
        return Ok(parse_unified(&out.stdout));
    }

    let tracked = runner
        .run_with(
            repo,
            &["ls-files", "--error-unmatch", "--", path],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if tracked.exit_code == 0 || !repo.join(path).is_file() {
        return Ok(Vec::new());
    }
    let no_index = runner
        .run_with(
            repo,
            &["diff", "--no-color", "--no-index", "--", "/dev/null", path],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    Ok(parse_unified(&no_index.stdout))
}

/// Stages (or with `unstage`, unstages) the selected hunks of one file.
pub async fn stage_hunks(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_indices: &[usize],
    unstage: bool,
) -> CoreResult<()> {
    let diffs = diff_path(runner, repo, path, unstage).await?;
    let file = diffs
        .iter()
        .find(|f| f.path == path)
        .or_else(|| diffs.first())
        .ok_or_else(|| {
            CoreError::new(ErrorKind::NotFound, "No changes were found for this file.")
                .with_actions(["Refresh the status and try again"])
        })?;

    let patch = build_patch(file, hunk_indices)?;
    apply_to_index(runner, repo, patch, unstage).await
}

/// Stages a single hunk by index.
pub async fn stage_hunk(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_index: usize,
) -> CoreResult<()> {
    stage_hunks(runner, repo, path, &[hunk_index], false).await
}

/// Unstages a single hunk by index.
pub async fn unstage_hunk(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_index: usize,
) -> CoreResult<()> {
    stage_hunks(runner, repo, path, &[hunk_index], true).await
}

/// Stages a single line within a hunk.
pub async fn stage_line(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_index: usize,
    line_index: usize,
) -> CoreResult<()> {
    stage_lines(runner, repo, path, hunk_index, &[line_index], false).await
}

/// Unstages a single line within a hunk.
pub async fn unstage_line(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_index: usize,
    line_index: usize,
) -> CoreResult<()> {
    stage_lines(runner, repo, path, hunk_index, &[line_index], true).await
}

/// Discards a single hunk from the working tree.
pub async fn discard_hunk(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_index: usize,
) -> CoreResult<()> {
    let diffs = diff_path(runner, repo, path, false).await?;
    let file = diffs
        .iter()
        .find(|f| f.path == path)
        .or_else(|| diffs.first())
        .ok_or_else(|| {
            CoreError::new(ErrorKind::NotFound, "No changes were found for this file.")
                .with_actions(["Refresh the status and try again"])
        })?;

    let patch = build_patch(file, &[hunk_index])?;
    let mut args = vec!["apply", "--reverse", "--whitespace=nowarn"];
    args.push("-");
    runner
        .run_with(
            repo,
            &args,
            RunOptions {
                stdin: Some(patch.into_bytes()),
                ..Default::default()
            },
        )
        .await
        .map_err(|e| {
            e.with_actions([
                "Refresh the status; the file may have changed",
                "Try discarding the whole file",
            ])
        })?;
    Ok(())
}

/// Builds a patch for one hunk that contains only the selected add or remove lines.
///
/// Unselected removals become context lines, so they stay in the file. Unselected
/// additions are dropped. The result applies cleanly to the index because Git
/// recounts the hunk.
pub fn build_line_patch(
    file: &FileDiff,
    hunk_index: usize,
    line_indices: &[usize],
) -> CoreResult<String> {
    if file.is_binary {
        return Err(CoreError::invalid("Binary files cannot be staged by line."));
    }
    let hunk = file.hunks.get(hunk_index).ok_or_else(|| {
        CoreError::invalid(format!("Hunk {hunk_index} does not exist in this diff."))
    })?;
    let selected: std::collections::HashSet<usize> = line_indices.iter().copied().collect();
    if selected.is_empty() {
        return Err(CoreError::invalid("Select at least one changed line."));
    }
    for &i in &selected {
        match hunk.lines.get(i).map(|l| l.kind) {
            Some(LineKind::Add) | Some(LineKind::Remove) => {}
            _ => {
                return Err(CoreError::invalid(
                    "Only added or removed lines can be selected.",
                ))
            }
        }
    }
    if hunk.lines.iter().any(|l| l.kind == LineKind::NoNewline) {
        return Err(CoreError::invalid(
            "Line selection is not available for this hunk because it changes the end of the file.",
        )
        .with_actions(["Stage the whole hunk instead"]));
    }

    let mut body = String::new();
    let (mut old_count, mut new_count) = (0u32, 0u32);
    for (i, line) in hunk.lines.iter().enumerate() {
        match line.kind {
            LineKind::Context => {
                body.push_str(&format!(" {}\n", line.text));
                old_count += 1;
                new_count += 1;
            }
            LineKind::Add => {
                if selected.contains(&i) {
                    body.push_str(&format!("+{}\n", line.text));
                    new_count += 1;
                }
            }
            LineKind::Remove => {
                old_count += 1;
                if selected.contains(&i) {
                    body.push_str(&format!("-{}\n", line.text));
                } else {
                    body.push_str(&format!(" {}\n", line.text));
                    new_count += 1;
                }
            }
            LineKind::NoNewline => {}
        }
    }

    let mut patch = file.header.clone();
    patch.push_str(&format!(
        "@@ -{},{} +{},{} @@\n",
        hunk.old_start, old_count, hunk.new_start, new_count
    ));
    patch.push_str(&body);
    Ok(patch)
}

/// Stages (or with `unstage`, unstages) only the selected lines of one hunk.
pub async fn stage_lines(
    runner: &GitRunner,
    repo: &Path,
    path: &str,
    hunk_index: usize,
    line_indices: &[usize],
    unstage: bool,
) -> CoreResult<()> {
    let diffs = diff_path(runner, repo, path, unstage).await?;
    let file = diffs
        .iter()
        .find(|f| f.path == path)
        .or_else(|| diffs.first())
        .ok_or_else(|| {
            CoreError::new(ErrorKind::NotFound, "No changes were found for this file.")
                .with_actions(["Refresh the status and try again"])
        })?;
    let patch = build_line_patch(file, hunk_index, line_indices)?;
    apply_to_index(runner, repo, patch, unstage).await
}

async fn apply_to_index(
    runner: &GitRunner,
    repo: &Path,
    patch: String,
    unstage: bool,
) -> CoreResult<()> {
    let mut args = vec!["apply", "--cached", "--recount", "--whitespace=nowarn"];
    if unstage {
        args.push("--reverse");
    }
    args.push("-");
    runner
        .run_with(
            repo,
            &args,
            RunOptions {
                stdin: Some(patch.into_bytes()),
                ..Default::default()
            },
        )
        .await
        .map_err(|e| {
            e.with_actions([
                "Refresh the status; the file may have changed",
                "Try staging the whole file",
            ])
        })?;
    Ok(())
}

pub fn validate_repo_path(path: &str) -> CoreResult<()> {
    if path.is_empty() || path.starts_with('/') || path.split('/').any(|seg| seg == "..") {
        return Err(CoreError::invalid(
            "Paths must be relative to the repository root.",
        ));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::diff::parse_unified;

    #[test]
    fn build_patch_keeps_header_and_only_selected_hunks() {
        let text = "diff --git a/f b/f\nindex 1..2 100644\n--- a/f\n+++ b/f\n\
@@ -1,1 +1,1 @@\n-a\n+A\n@@ -5,1 +5,1 @@\n-e\n+E\n@@ -9,1 +9,1 @@\n-i\n+I\n";
        let file = parse_unified(text).remove(0);
        let patch = build_patch(&file, &[2, 0]).unwrap();
        assert!(patch.starts_with("diff --git a/f b/f\n"));
        assert!(patch.contains("+A\n"));
        assert!(patch.contains("+I\n"));
        assert!(!patch.contains("+E\n"));
    }

    #[test]
    fn build_patch_rejects_empty_and_out_of_range_selection() {
        let text = "diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+A\n";
        let file = parse_unified(text).remove(0);
        assert!(build_patch(&file, &[]).is_err());
        assert!(build_patch(&file, &[3]).is_err());
    }

    #[test]
    fn rejects_absolute_and_parent_paths() {
        assert!(validate_repo_path("/etc/passwd").is_err());
        assert!(validate_repo_path("../x").is_err());
        assert!(validate_repo_path("src/main.rs").is_ok());
    }
}
