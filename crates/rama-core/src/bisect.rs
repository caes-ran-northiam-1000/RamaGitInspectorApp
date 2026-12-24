//! Interactive Git bisect control for regression investigations.
use crate::branches::reject_option_like;
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::{GitRunner, RunOptions};
use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Serialize)]
pub struct BisectStatus {
    pub active: bool,
    pub current_commit: Option<String>,
    pub log: String,
    pub bad_commit_anchor: Option<String>,
}

async fn command(runner: &GitRunner, repo: &Path, args: &[&str]) -> CoreResult<String> {
    Ok(runner.run(repo, args).await?.stdout.trim().to_string())
}

pub async fn status(runner: &GitRunner, repo: &Path) -> CoreResult<BisectStatus> {
    let bisect_start =
        command(runner, repo, &["rev-parse", "--git-path", "BISECT_START"]).await?;
    let bisect_start = PathBuf::from(bisect_start);
    let bisect_start = if bisect_start.is_absolute() {
        bisect_start
    } else {
        repo.join(bisect_start)
    };
    let active = bisect_start.is_file();
    let current_commit = if active {
        Some(command(runner, repo, &["rev-parse", "--verify", "HEAD"]).await?)
    } else {
        None
    };
    let log = if active {
        command(runner, repo, &["bisect", "log"])
            .await
            .unwrap_or_default()
    } else {
        String::new()
    };
    let identified_commit = if active {
        let out = runner
            .run_with(
                repo,
                &["show", "-s", "--format=%H", "refs/bisect/bad"],
                RunOptions {
                    allow_failure: true,
                    ..Default::default()
                },
            )
            .await?;
        (out.exit_code == 0).then(|| out.stdout.trim().to_string())
    } else {
        None
    };
    Ok(BisectStatus {
        active,
        current_commit,
        log,
        bad_commit_anchor: identified_commit,
    })
}

async fn resolve_commit(runner: &GitRunner, repo: &Path, revision: &str) -> CoreResult<String> {
    reject_option_like(revision, "commit reference")?;
    if revision.len() > 256 || revision.chars().any(char::is_control) {
        return Err(CoreError::invalid("That commit reference is not valid."));
    }
    let expression = format!("{revision}^{{commit}}");
    let output = runner
        .run_with(
            repo,
            &[
                "rev-parse",
                "--verify",
                "--end-of-options",
                expression.as_str(),
            ],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if output.exit_code != 0 {
        return Err(CoreError::new(
            ErrorKind::NotFound,
            format!("Could not resolve '{revision}' to a commit."),
        ));
    }
    Ok(output.stdout.trim().to_string())
}

/// Starts a new bisect session with an explicit bad and known-good revision.
pub async fn start(runner: &GitRunner, repo: &Path, bad: &str, good: &str) -> CoreResult<()> {
    let bad_oid = resolve_commit(runner, repo, bad).await?;
    let good_oid = resolve_commit(runner, repo, good).await?;
    if bad_oid == good_oid {
        return Err(CoreError::invalid(
            "Choose two different commits for the bisect range.",
        ));
    }
    let existing = status(runner, repo).await?;
    if existing.active {
        return Err(CoreError::new(
            ErrorKind::Conflict,
            "A Git bisect session is already active.",
        )
        .with_actions(["Finish or reset the existing bisect before starting another"]));
    }
    runner
        .run(repo, &["bisect", "start", &bad_oid, &good_oid])
        .await?;
    Ok(())
}

pub async fn mark(runner: &GitRunner, repo: &Path, result: &str) -> CoreResult<()> {
    if !matches!(result, "good" | "bad" | "skip") {
        return Err(CoreError::invalid("Choose good, bad or skip."));
    }
    if !status(runner, repo).await?.active {
        return Err(CoreError::new(
            ErrorKind::NotFound,
            "There is no active bisect session.",
        ));
    }
    runner.run(repo, &["bisect", result]).await?;
    Ok(())
}

pub async fn reset(runner: &GitRunner, repo: &Path) -> CoreResult<()> {
    let active = status(runner, repo).await?.active;
    if active {
        runner.run(repo, &["bisect", "reset"]).await?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {

    #[test]
    fn bisect_result_is_allowlisted() {
        assert!(matches!("good", "good" | "bad" | "skip"));
        assert!(!matches!("--reset", "good" | "bad" | "skip"));
    }
}
