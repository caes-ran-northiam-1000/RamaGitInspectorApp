//! Interactive rebase driven by a todo list written through `GIT_SEQUENCE_EDITOR`.
//!
//! The caller supplies the desired steps. We render them to a todo file, and the
//! sequence editor simply copies that file over Git's generated todo. Message
//! editing for squash is disabled (`GIT_EDITOR=true`), so Git keeps the combined
//! message, which the UI shows before the user confirms.

use crate::branches::reject_option_like;
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::{GitRunner, RunOptions};
use serde::Deserialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TodoAction {
    Pick,
    Squash,
    Fixup,
    Drop,
}

impl TodoAction {
    fn verb(self) -> &'static str {
        match self {
            TodoAction::Pick => "pick",
            TodoAction::Squash => "squash",
            TodoAction::Fixup => "fixup",
            TodoAction::Drop => "drop",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
pub struct TodoStep {
    pub sha: String,
    pub subject: String,
    pub action: TodoAction,
}

/// Checks the plan before anything runs: hex ids, no duplicates, and no squash or
/// fixup as the first step, because there is nothing above it to combine into.
pub fn validate_steps(steps: &[TodoStep]) -> CoreResult<()> {
    if steps.is_empty() {
        return Err(CoreError::invalid("The plan has no commits."));
    }
    for step in steps {
        let hex = step.sha.len() >= 7
            && step.sha.len() <= 64
            && step.sha.bytes().all(|b| b.is_ascii_hexdigit());
        if !hex {
            return Err(CoreError::invalid(
                "The plan contains an invalid commit id.",
            ));
        }
    }
    let mut seen = std::collections::HashSet::new();
    if steps.iter().any(|s| !seen.insert(s.sha.as_str())) {
        return Err(CoreError::invalid(
            "A commit appears more than once in the plan.",
        ));
    }
    let first_kept = steps.iter().find(|s| s.action != TodoAction::Drop);
    if let Some(first) = first_kept {
        if matches!(first.action, TodoAction::Squash | TodoAction::Fixup) {
            return Err(CoreError::invalid(
                "The first commit cannot be squashed or fixed up into an earlier one.",
            ));
        }
    }
    Ok(())
}

/// Renders the todo file exactly as Git expects it: `<verb> <sha> <subject>` per line.
pub fn render_todo(steps: &[TodoStep]) -> String {
    let mut out = String::new();
    for step in steps {
        let subject: String = step
            .subject
            .chars()
            .map(|c| if c == '\n' || c == '\r' { ' ' } else { c })
            .collect();
        out.push_str(&format!(
            "{} {} {}\n",
            step.action.verb(),
            step.sha,
            subject
        ));
    }
    out
}

/// Single-quotes a path for `sh -c`, escaping embedded quotes.
pub fn shell_quote(path: &Path) -> String {
    format!("'{}'", path.to_string_lossy().replace('\'', "'\\''"))
}

fn scratch_file(repo: &Path) -> PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    std::env::temp_dir().join(format!(
        "rama-rebase-{}-{}-{}.todo",
        std::process::id(),
        nanos,
        repo.file_name().and_then(|n| n.to_str()).unwrap_or("repo")
    ))
}

/// Rebases the commits after `base` according to `steps`. Commits omitted from
/// `steps` are dropped, so callers must pass the whole range.
pub async fn run_interactive(
    runner: &GitRunner,
    repo: &Path,
    base: &str,
    steps: &[TodoStep],
) -> CoreResult<()> {
    reject_option_like(base, "base commit")?;
    validate_steps(steps)?;
    let todo_path = scratch_file(repo);
    std::fs::write(&todo_path, render_todo(steps)).map_err(|e| {
        CoreError::new(ErrorKind::Io, "Could not write the rebase plan.")
            .with_details(e.to_string())
    })?;
    let editor = format!("cp {}", shell_quote(&todo_path));
    let env = vec![
        ("GIT_SEQUENCE_EDITOR".to_string(), editor),
        ("GIT_EDITOR".to_string(), "true".to_string()),
    ];
    let result = runner
        .run_with(
            repo,
            &["rebase", "-i", base],
            RunOptions {
                env,
                ..Default::default()
            },
        )
        .await;
    let _ = std::fs::remove_file(&todo_path);
    result.map(|_| ()).map_err(|e| {
        if e.kind == ErrorKind::Conflict {
            e.with_actions([
                "Resolve the conflicts, stage the files, then continue",
                "Or abort the rebase",
            ])
        } else {
            e
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn step(sha: &str, action: TodoAction) -> TodoStep {
        TodoStep {
            sha: sha.into(),
            subject: "subject\nwith newline".into(),
            action,
        }
    }

    #[test]
    fn renders_one_line_per_step_without_newlines_in_subjects() {
        let text = render_todo(&[
            step("abcdef1", TodoAction::Pick),
            step("1234567", TodoAction::Fixup),
        ]);
        assert_eq!(
            text,
            "pick abcdef1 subject with newline\nfixup 1234567 subject with newline\n"
        );
    }

    #[test]
    fn rejects_bad_plans() {
        assert!(validate_steps(&[]).is_err());
        assert!(validate_steps(&[step("--exec", TodoAction::Pick)]).is_err());
        assert!(validate_steps(&[step("abcdef1", TodoAction::Squash)]).is_err());
        assert!(validate_steps(&[
            step("abcdef1", TodoAction::Pick),
            step("abcdef1", TodoAction::Pick)
        ])
        .is_err());
        assert!(validate_steps(&[
            step("abcdef1", TodoAction::Pick),
            step("1234567", TodoAction::Squash)
        ])
        .is_ok());
    }

    #[test]
    fn quotes_paths_safely() {
        assert_eq!(
            shell_quote(Path::new("/tmp/it's here")),
            "'/tmp/it'\\''s here'"
        );
    }
}
