//! Tags: list, create (lightweight or annotated), delete, and push or delete on a remote.

use crate::branches::reject_option_like;
use crate::error::CoreResult;
use crate::runner::{GitRunner, RunOptions};
use crate::safety;
use serde::Serialize;
use std::path::Path;

const FORMAT: &str = "--format=%(refname)\t%(refname:short)\t%(objectname)\t%(objecttype)\t%(taggerdate:unix)\t%(contents:subject)";

#[derive(Debug, Clone, Serialize, PartialEq)]
pub struct TagInfo {
    pub name: String,
    pub oid: String,
    pub annotated: bool,
    pub tagged_unix: u64,
    pub subject: String,
}

pub async fn list(runner: &GitRunner, repo: &Path) -> CoreResult<Vec<TagInfo>> {
    let out = runner
        .run(repo, &["for-each-ref", FORMAT, "refs/tags"])
        .await?;
    Ok(out
        .stdout
        .lines()
        .filter_map(|line| {
            let f: Vec<&str> = line.splitn(6, '\t').collect();
            if f.len() < 6 {
                return None;
            }
            Some(TagInfo {
                name: f[1].to_string(),
                oid: f[2].to_string(),
                annotated: f[3] == "tag",
                tagged_unix: f[4].parse().unwrap_or(0),
                subject: f[5].to_string(),
            })
        })
        .collect())
}

pub async fn create(
    runner: &GitRunner,
    repo: &Path,
    name: &str,
    target: Option<&str>,
    message: Option<&str>,
) -> CoreResult<()> {
    reject_option_like(name, "tag name")?;
    if let Some(t) = target {
        reject_option_like(t, "target")?;
    }
    let mut args: Vec<&str> = vec!["tag"];
    let msg = message.map(str::trim).filter(|m| !m.is_empty());
    if msg.is_some() {
        args.push("-a");
    }
    args.push(name);
    if let Some(m) = msg {
        args.push("-m");
        args.push(m);
    }
    if let Some(t) = target {
        args.push(t);
    }
    runner.run(repo, &args).await?;
    Ok(())
}

/// Deletes a local tag after writing a backup ref. Returns the backup ref name.
pub async fn delete(runner: &GitRunner, repo: &Path, name: &str) -> CoreResult<String> {
    reject_option_like(name, "tag")?;
    let tag_ref = format!("refs/tags/{name}");
    let oid = runner
        .run(repo, &["rev-parse", "--verify", tag_ref.as_str()])
        .await?
        .stdout
        .trim()
        .to_string();
    let backup = safety::create_backup(runner, repo, &format!("tag-{name}"), &oid).await?;
    runner.run(repo, &["tag", "-d", name]).await?;
    Ok(backup)
}

pub async fn push(
    runner: &GitRunner,
    repo: &Path,
    remote: &str,
    name: &str,
    env: Vec<(String, String)>,
) -> CoreResult<()> {
    reject_option_like(remote, "remote")?;
    reject_option_like(name, "tag")?;
    let refspec = format!("refs/tags/{name}:refs/tags/{name}");
    runner
        .run_with(
            repo,
            &["push", remote, refspec.as_str()],
            RunOptions {
                env,
                ..Default::default()
            },
        )
        .await?;
    Ok(())
}

/// Deletes a tag on a remote. The UI requires the user to type the tag name first.
pub async fn delete_remote(
    runner: &GitRunner,
    repo: &Path,
    remote: &str,
    name: &str,
    env: Vec<(String, String)>,
) -> CoreResult<()> {
    reject_option_like(remote, "remote")?;
    reject_option_like(name, "tag")?;
    let refspec = format!(":refs/tags/{name}");
    runner
        .run_with(
            repo,
            &["push", remote, refspec.as_str()],
            RunOptions {
                env,
                ..Default::default()
            },
        )
        .await?;
    Ok(())
}
