//! Repository discovery and validation.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::GitRunner;
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum RepoKind {
    Normal,
    Bare,
    LinkedWorktree,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct RepoInfo {
    /// Working-tree root for normal and linked repositories; the git dir for bare ones.
    pub path: String,
    pub name: String,
    pub kind: RepoKind,
    pub git_dir: String,
    pub common_dir: String,
    pub head_branch: Option<String>,
    pub head_oid: Option<String>,
    /// HEAD points at a branch with no commits yet.
    pub unborn: bool,
    pub detached: bool,
    /// Bare repositories are shown read-only.
    pub read_only: bool,
}

/// Validates that `path` is inside a Git repository and describes it.
///
/// Opening a subfolder normalizes to the repository root, which is what the UI
/// shows. Symlinks are resolved so the same repository is never added twice.
pub async fn open(runner: &GitRunner, path: &Path) -> CoreResult<RepoInfo> {
    if !path.is_dir() {
        return Err(
            CoreError::new(ErrorKind::NotFound, "The selected folder does not exist.")
                .with_actions(["Choose a different folder"]),
        );
    }
    let canonical: PathBuf = std::fs::canonicalize(path)?;
    let display = canonical.to_string_lossy().into_owned();

    let probe = runner
        .run_with(
            &canonical,
            &["rev-parse", "--is-bare-repository"],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if probe.exit_code != 0 {
        return Err(CoreError::not_a_repository(&display));
    }
    let is_bare = probe.stdout.trim() == "true";

    let git_dir = read_line(runner, &canonical, &["rev-parse", "--absolute-git-dir"]).await?;
    let common_raw = read_line(runner, &canonical, &["rev-parse", "--git-common-dir"]).await?;
    let common_dir = resolve_against(&canonical, &common_raw);

    let (root, kind) = if is_bare {
        (git_dir.clone(), RepoKind::Bare)
    } else {
        let top = read_line(runner, &canonical, &["rev-parse", "--show-toplevel"]).await?;
        let kind =
            if std::fs::canonicalize(&common_dir).ok() != std::fs::canonicalize(&git_dir).ok() {
                RepoKind::LinkedWorktree
            } else {
                RepoKind::Normal
            };
        (top, kind)
    };

    let head_branch = runner
        .run_with(
            Path::new(&root),
            &["symbolic-ref", "-q", "--short", "HEAD"],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let head_branch = (head_branch.exit_code == 0).then(|| head_branch.stdout.trim().to_string());

    let head = runner
        .run_with(
            Path::new(&root),
            &["rev-parse", "--verify", "-q", "HEAD"],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let head_oid = (head.exit_code == 0).then(|| head.stdout.trim().to_string());

    let name = Path::new(&root)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| root.clone());

    Ok(RepoInfo {
        path: root,
        name,
        kind,
        git_dir,
        common_dir: common_dir.to_string_lossy().into_owned(),
        unborn: head_branch.is_some() && head_oid.is_none(),
        detached: head_branch.is_none() && head_oid.is_some(),
        head_branch,
        head_oid,
        read_only: is_bare,
    })
}

/// Creates a new repository with `git init`. Returns the opened repository.
pub async fn init(
    runner: &GitRunner,
    path: &Path,
    default_branch: Option<&str>,
) -> CoreResult<RepoInfo> {
    std::fs::create_dir_all(path)?;
    let mut args = vec!["init".to_string()];
    if let Some(branch) = default_branch {
        crate::branches::validate_name(runner, branch).await?;
        args.push(format!("--initial-branch={branch}"));
    }
    runner.run(path, &args).await?;
    open(runner, path).await
}

async fn read_line<S: AsRef<str>>(
    runner: &GitRunner,
    cwd: &Path,
    args: &[S],
) -> CoreResult<String> {
    let out = runner.run(cwd, args).await?;
    Ok(out.stdout.trim().to_string())
}

fn resolve_against(base: &Path, value: &str) -> PathBuf {
    let p = PathBuf::from(value);
    let joined = if p.is_absolute() { p } else { base.join(p) };
    std::fs::canonicalize(&joined).unwrap_or(joined)
}
