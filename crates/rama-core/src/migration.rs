//! Migration of a local repository to a (new) GitHub repository.
//!
//! The flow is split so each step can be shown and reviewed:
//! 1. `plan`: read-only. Compares local refs with the remote, reports blockers.
//! 2. `configure_remote`: applies the chosen remote strategy and optional backup.
//! 3. `push_refs`: pushes exactly the selected refs, never with force.
//! 4. `verify`: re-reads the remote and confirms every pushed ref matches.
//!
//! Divergent histories are blocked in this version (design plan section 15):
//! if the destination already has refs, the plan reports a blocker instead of
//! pushing.

use crate::branches::reject_option_like;
use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::github::auth::git_auth_env;
use crate::remotes::validate_remote_name;
use crate::runner::{GitRunner, ProgressFn, RunOptions};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum RemoteStrategy {
    /// Point `origin` at the new repository.
    ReplaceOrigin,
    /// Keep `origin`; add the new repository under another name.
    AddNamed { name: String },
    /// Rename the existing `origin` to a backup name, then add the new `origin`.
    RenameOrigin { backup_name: String },
}

#[derive(Debug, Clone, Deserialize, PartialEq, Eq)]
pub struct MigrationTarget {
    pub owner: String,
    pub repo_name: String,
    pub use_ssh: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(tag = "action", rename_all = "snake_case")]
pub enum RefAction {
    Create,
    UpToDate,
    Skip { reason: String },
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct RefPlan {
    /// Full ref name, e.g. `refs/heads/main` or `refs/tags/v1.0`.
    pub name: String,
    pub local_oid: String,
    pub remote_oid: Option<String>,
    pub action: RefAction,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct MigrationPlan {
    pub target_url: String,
    pub remote_name: String,
    pub previous_origin_url: Option<String>,
    pub remote_ref_count: usize,
    pub blockers: Vec<String>,
    pub refs: Vec<RefPlan>,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct VerifyReport {
    pub ok: bool,
    pub checked: usize,
    pub mismatches: Vec<String>,
}

pub fn target_url(target: &MigrationTarget) -> CoreResult<String> {
    reject_option_like(&target.owner, "owner")?;
    reject_option_like(&target.repo_name, "repository name")?;
    Ok(if target.use_ssh {
        format!("git@github.com:{}/{}.git", target.owner, target.repo_name)
    } else {
        format!(
            "https://github.com/{}/{}.git",
            target.owner, target.repo_name
        )
    })
}

fn remote_name_for(strategy: &RemoteStrategy) -> &str {
    match strategy {
        RemoteStrategy::ReplaceOrigin | RemoteStrategy::RenameOrigin { .. } => "origin",
        RemoteStrategy::AddNamed { name } => name.as_str(),
    }
}

/// Lists `(oid, refname)` pairs on a remote, excluding peeled tags.
pub async fn list_remote_refs(
    runner: &GitRunner,
    repo: &Path,
    url: &str,
    token: Option<&str>,
) -> CoreResult<Vec<(String, String)>> {
    reject_option_like(url, "remote URL")?;
    crate::sync::validate_remote_url(url)?;
    let env = token.map(git_auth_env).unwrap_or_default();
    let out = runner
        .run_with(
            repo,
            &["ls-remote", "--refs", "--", url],
            RunOptions {
                env,
                ..Default::default()
            },
        )
        .await?;
    Ok(out
        .stdout
        .lines()
        .filter_map(|l| l.split_once('\t'))
        .map(|(oid, name)| (oid.to_string(), name.to_string()))
        .collect())
}

async fn local_refs(runner: &GitRunner, repo: &Path) -> CoreResult<HashMap<String, String>> {
    let out = runner
        .run(
            repo,
            &[
                "for-each-ref",
                "--format=%(refname)\t%(objectname)",
                "refs/heads",
                "refs/tags",
            ],
        )
        .await?;
    Ok(out
        .stdout
        .lines()
        .filter_map(|l| l.split_once('\t'))
        .map(|(name, oid)| (name.to_string(), oid.to_string()))
        .collect())
}

/// Read-only plan. `selected_refs` are full ref names; an empty list selects every local branch and tag.
pub async fn plan(
    runner: &GitRunner,
    repo: &Path,
    url: &str,
    strategy: &RemoteStrategy,
    selected_refs: &[String],
    token: Option<&str>,
) -> CoreResult<MigrationPlan> {
    reject_option_like(url, "remote URL")?;
    let url = url.to_string();
    let remote_name = remote_name_for(strategy).to_string();
    validate_remote_name(&remote_name)?;

    let previous = runner
        .run_with(
            repo,
            &["remote", "get-url", "origin"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let previous_origin_url = (previous.exit_code == 0).then(|| previous.stdout.trim().to_string());

    let remote = list_remote_refs(runner, repo, &url, token).await?;
    let locals = local_refs(runner, repo).await?;

    let mut blockers = Vec::new();
    if !remote.is_empty() {
        blockers.push(format!(
            "The destination repository already has {} ref(s). Divergent history is not resolved in this version. Use an empty repository, or push to a new branch name.",
            remote.len()
        ));
    }
    let remote_map: HashMap<&str, &str> = remote
        .iter()
        .map(|(o, n)| (n.as_str(), o.as_str()))
        .collect();

    let mut names: Vec<String> = if selected_refs.is_empty() {
        locals.keys().cloned().collect()
    } else {
        selected_refs.to_vec()
    };
    names.sort();
    names.dedup();

    let mut refs = Vec::new();
    for name in names {
        if !(name.starts_with("refs/heads/") || name.starts_with("refs/tags/")) {
            return Err(CoreError::invalid(format!(
                "'{name}' cannot be migrated. Only branches and tags can be selected."
            )));
        }
        let Some(local_oid) = locals.get(&name).cloned() else {
            return Err(CoreError::new(
                ErrorKind::NotFound,
                format!("'{name}' does not exist locally."),
            ));
        };
        let remote_oid = remote_map.get(name.as_str()).map(|s| s.to_string());
        let action = match &remote_oid {
            None => RefAction::Create,
            Some(r) if *r == local_oid => RefAction::UpToDate,
            Some(_) => RefAction::Skip {
                reason: "The destination has a different commit here. Pushing would need force, which is not allowed.".into(),
            },
        };
        refs.push(RefPlan {
            name,
            local_oid,
            remote_oid,
            action,
        });
    }

    Ok(MigrationPlan {
        target_url: url,
        remote_name,
        previous_origin_url,
        remote_ref_count: remote.len(),
        blockers,
        refs,
    })
}

/// Applies the remote strategy. Returns the name of the remote that now points at the target.
pub async fn configure_remote(
    runner: &GitRunner,
    repo: &Path,
    strategy: &RemoteStrategy,
    url: &str,
    backup_previous: bool,
) -> CoreResult<String> {
    crate::sync::validate_remote_url(url)?;
    let existing = remote_exists(runner, repo, "origin").await?;
    let previous_origin = if existing {
        Some(
            runner
                .run(repo, &["remote", "get-url", "origin"])
                .await?
                .stdout
                .trim()
                .to_string(),
        )
    } else {
        None
    };

    let name = match strategy {
        RemoteStrategy::ReplaceOrigin => {
            set_or_add(runner, repo, "origin", url).await?;
            "origin".to_string()
        }
        RemoteStrategy::AddNamed { name } => {
            validate_remote_name(name)?;
            set_or_add(runner, repo, name, url).await?;
            name.clone()
        }
        RemoteStrategy::RenameOrigin { backup_name } => {
            validate_remote_name(backup_name)?;
            if existing {
                runner
                    .run(repo, &["remote", "rename", "origin", backup_name])
                    .await?;
            }
            runner.run(repo, &["remote", "add", "origin", url]).await?;
            "origin".to_string()
        }
    };

    if backup_previous {
        if let Some(old) = previous_origin.filter(|o| !o.is_empty()) {
            // Only the URL is stored, never credentials (see redact).
            let key = format!(
                "inspector.previousurl-{}",
                match strategy {
                    RemoteStrategy::RenameOrigin { backup_name } => backup_name.as_str(),
                    _ => "origin",
                }
            );
            let redacted = crate::redact::redact(&old);
            runner
                .run(
                    repo,
                    &["config", "--local", key.as_str(), redacted.as_str()],
                )
                .await?;
        }
    }
    Ok(name)
}

async fn remote_exists(runner: &GitRunner, repo: &Path, name: &str) -> CoreResult<bool> {
    let out = runner
        .run_with(
            repo,
            &["remote", "get-url", name],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    Ok(out.exit_code == 0)
}

async fn set_or_add(runner: &GitRunner, repo: &Path, name: &str, url: &str) -> CoreResult<()> {
    if remote_exists(runner, repo, name).await? {
        runner.run(repo, &["remote", "set-url", name, url]).await?;
    } else {
        runner.run(repo, &["remote", "add", name, url]).await?;
    }
    Ok(())
}

/// Pushes the planned refs that are still `Create`. Never forces.
pub async fn push_refs(
    runner: &GitRunner,
    repo: &Path,
    remote: &str,
    plan: &MigrationPlan,
    token: Option<&str>,
    op_id: Option<String>,
    progress: Option<ProgressFn<'_>>,
) -> CoreResult<usize> {
    if !plan.blockers.is_empty() {
        return Err(
            CoreError::new(ErrorKind::DivergedHistory, plan.blockers[0].clone()).with_actions([
                "Use an empty destination repository",
                "Push to a new branch name instead",
            ]),
        );
    }
    let specs: Vec<String> = plan
        .refs
        .iter()
        .filter(|r| r.action == RefAction::Create)
        .map(|r| format!("{0}:{0}", r.name))
        .collect();
    if specs.is_empty() {
        return Ok(0);
    }
    let env = token.map(git_auth_env).unwrap_or_default();
    let mut args: Vec<&str> = vec!["push", "--progress", remote];
    args.extend(specs.iter().map(String::as_str));
    runner
        .run_with(
            repo,
            &args,
            RunOptions {
                op_id,
                progress,
                env,
                ..Default::default()
            },
        )
        .await
        .map_err(|e| {
            if e.kind == ErrorKind::RemoteRejected {
                e.with_actions(["Refresh the plan; the destination may have changed"])
            } else {
                e
            }
        })?;
    Ok(specs.len())
}

/// Re-reads the remote and confirms every planned ref now points at the local commit.
pub async fn verify(
    runner: &GitRunner,
    repo: &Path,
    plan: &MigrationPlan,
    token: Option<&str>,
) -> CoreResult<VerifyReport> {
    let remote: HashMap<String, String> = list_remote_refs(runner, repo, &plan.target_url, token)
        .await?
        .into_iter()
        .map(|(oid, name)| (name, oid))
        .collect();
    let mut mismatches = Vec::new();
    for r in &plan.refs {
        match remote.get(&r.name) {
            Some(oid) if *oid == r.local_oid => {}
            Some(oid) => mismatches.push(format!(
                "{} is {} on GitHub but {} locally",
                r.name,
                short(oid),
                short(&r.local_oid)
            )),
            None => mismatches.push(format!("{} is missing on GitHub", r.name)),
        }
    }
    Ok(VerifyReport {
        ok: mismatches.is_empty(),
        checked: plan.refs.len(),
        mismatches,
    })
}

fn short(oid: &str) -> &str {
    &oid[..oid.len().min(7)]
}
