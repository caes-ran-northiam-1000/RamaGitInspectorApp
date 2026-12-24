//! GitHub CLI integration using the `gh` command-line tool.
//!
//! This module provides functions to detect GitHub CLI, inspect authentication
//! status, manage accounts, and inspect repository information using the GitHub CLI.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::redact::redact;
use crate::runner::{GitRunner, RunOptions};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use std::env;
use std::path::{Path, PathBuf};

/// Finds the user's installed GitHub CLI even when the desktop app was
/// launched from Finder with a reduced PATH. A custom path can be supplied
/// without changing the system PATH by setting RAMA_GH_PATH.
fn gh_executable() -> Option<PathBuf> {
    if let Some(configured) = env::var_os("RAMA_GH_PATH").map(PathBuf::from) {
        if configured.is_file() {
            return Some(configured);
        }
    }
    if let Ok(found) = which::which("gh") {
        return Some(found);
    }

    let mut candidates = Vec::new();
    #[cfg(target_os = "macos")]
    candidates.extend([
        PathBuf::from("/opt/homebrew/bin/gh"),
        PathBuf::from("/usr/local/bin/gh"),
        PathBuf::from("/usr/bin/gh"),
    ]);
    #[cfg(target_os = "linux")]
    candidates.extend([
        PathBuf::from("/usr/local/bin/gh"),
        PathBuf::from("/usr/bin/gh"),
        PathBuf::from("/snap/bin/gh"),
    ]);
    #[cfg(target_os = "windows")]
    candidates.extend([
        PathBuf::from(r"C:\Program Files\GitHub CLI\gh.exe"),
        PathBuf::from(r"C:\Program Files (x86)\GitHub CLI\gh.exe"),
    ]);
    if let Some(home) = env::var_os("HOME").map(PathBuf::from) {
        candidates.extend([
            home.join(".local/bin/gh"),
            home.join(".local/share/mise/shims/gh"),
            home.join(".asdf/shims/gh"),
        ]);
    }
    candidates.into_iter().find(|candidate| candidate.is_file())
}

fn gh_command() -> PathBuf {
    gh_executable().unwrap_or_else(|| PathBuf::from("gh"))
}

/// Result of checking GitHub CLI installation and version.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GhCliInfo {
    pub installed: bool,
    pub version: Option<String>,
    pub executable_path: Option<String>,
    pub accessible: bool,
}

/// Authentication status for a GitHub account.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum AuthStatus {
    Authenticated { username: String, hostname: String },
    NotAuthenticated,
    Expired,
    GhUnavailable,
    Unknown,
}

/// Information about a GitHub account.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GhAccount {
    pub username: String,
    pub hostname: String,
    pub is_active: bool,
}

/// Repository permission level.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PermissionLevel {
    Admin,
    Maintain,
    Write,
    Triage,
    Read,
    Unknown,
}

/// GitHub repository information.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GhRepoInfo {
    pub owner: String,
    pub name: String,
    pub full_name: String,
    pub private: bool,
    pub default_branch: Option<String>,
    pub description: Option<String>,
    pub html_url: String,
    pub viewer_permission: PermissionLevel,
}

/// Remote URL information parsed from a Git remote.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RemoteUrlInfo {
    pub hostname: String,
    pub owner: String,
    pub repo_name: String,
    pub is_ssh: bool,
    pub full_url: String,
}

/// Parses SSH and HTTPS GitHub remotes for the workspace overview.
/// Credentials in HTTPS URLs are not returned to the UI or operation journal.
pub fn parse_remote_url(url: &str) -> Option<RemoteUrlInfo> {
    let (hostname, path, is_ssh) = if let Some(rest) = url.strip_prefix("git@") {
        let (host, path) = rest.split_once(':')?;
        (host, path, true)
    } else if let Some(rest) = url.strip_prefix("ssh://") {
        let rest = rest.strip_prefix("git@").unwrap_or(rest);
        let (host, path) = rest.split_once('/')?;
        (host.split('@').next_back().unwrap_or(host), path, true)
    } else if let Some(rest) = url
        .strip_prefix("https://")
        .or_else(|| url.strip_prefix("http://"))
    {
        let (host, path) = rest.split_once('/')?;
        (host.rsplit('@').next().unwrap_or(host), path, false)
    } else {
        return None;
    };

    let path = path
        .split(|character| character == '?' || character == '#')
        .next()
        .unwrap_or(path);
    let path = path.trim_end_matches('/');
    let path = path.strip_suffix(".git").unwrap_or(path);
    let (owner, repo_name) = path.split_once('/')?;
    if hostname.is_empty() || owner.is_empty() || repo_name.is_empty() || repo_name.contains('/') {
        return None;
    }
    Some(RemoteUrlInfo {
        hostname: hostname.to_string(),
        owner: owner.to_string(),
        repo_name: repo_name.to_string(),
        is_ssh,
        full_url: crate::redact::redact(url),
    })
}

/// Comprehensive GitHub workspace state.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubWorkspaceState {
    pub gh_cli: GhCliInfo,
    pub auth_status: AuthStatus,
    pub accounts: Vec<GhAccount>,
    pub has_remote: bool,
    pub remote_urls: Vec<RemoteUrlInfo>,
    pub repo_info: Option<GhRepoInfo>,
    pub current_branch: Option<String>,
    pub upstream_branch: Option<String>,
    pub ahead_count: Option<usize>,
    pub behind_count: Option<usize>,
    pub git_user_name: Option<String>,
    pub git_user_email: Option<String>,
    pub git_config_source: Option<String>,
}

/// Checks if GitHub CLI is installed and returns version information.
pub async fn check_gh_cli() -> CoreResult<GhCliInfo> {
    let Some(executable) = gh_executable() else {
        return Ok(GhCliInfo {
            installed: false,
            version: None,
            executable_path: None,
            accessible: false,
        });
    };
    let result = std::process::Command::new(&executable)
        .arg("--version")
        .output();

    match result {
        Ok(output) if output.status.success() => {
            let version_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
            let version = version_str
                .split_whitespace()
                .nth(2)
                .map(|value| value.to_string());
            Ok(GhCliInfo {
                installed: true,
                version,
                executable_path: executable.to_str().map(String::from),
                accessible: true,
            })
        }
        Ok(_) => Ok(GhCliInfo {
            installed: true,
            version: None,
            executable_path: executable.to_str().map(String::from),
            accessible: false,
        }),
        Err(_) => Ok(GhCliInfo {
            installed: false,
            version: None,
            executable_path: None,
            accessible: false,
        }),
    }
}

/// Gets the current GitHub authentication status. The CLI writes status details
/// to stderr on some versions, so inspect both output streams.
pub async fn get_auth_status() -> CoreResult<AuthStatus> {
    let result = tokio::process::Command::new(gh_command())
        .args(["auth", "status"])
        .output()
        .await;

    match result {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);
            let combined = format!("{stdout}\n{stderr}");
            let lower = combined.to_ascii_lowercase();

            if output.status.success() {
                let logged_line = combined
                    .lines()
                    .find(|line| line.to_ascii_lowercase().contains("logged in to"));
                if let Some(line) = logged_line {
                    let lower_line = line.to_ascii_lowercase();
                    let hostname = lower_line
                        .split_once("logged in to ")
                        .map(|(_, rest)| rest.split_whitespace().next().unwrap_or(""))
                        .unwrap_or("")
                        .trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '.' && c != '-')
                        .to_string();
                    let username = line
                        .split_once(" account ")
                        .map(|(_, rest)| rest.split_whitespace().next().unwrap_or(""))
                        .or_else(|| {
                            line.split_once(" as ")
                                .map(|(_, rest)| rest.split_whitespace().next().unwrap_or(""))
                        })
                        .unwrap_or("")
                        .trim_matches(|c: char| !c.is_ascii_alphanumeric() && c != '-' && c != '_')
                        .to_string();
                    if !username.is_empty() && !hostname.is_empty() {
                        return Ok(AuthStatus::Authenticated { username, hostname });
                    }
                }
                Ok(AuthStatus::Unknown)
            } else if lower.contains("not logged in") || lower.contains("not logged into") {
                Ok(AuthStatus::NotAuthenticated)
            } else if lower.contains("token has expired")
                || lower.contains("authentication token has expired")
            {
                Ok(AuthStatus::Expired)
            } else if lower.contains("gh: command not found") {
                Ok(AuthStatus::GhUnavailable)
            } else {
                Ok(AuthStatus::Unknown)
            }
        }
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(AuthStatus::GhUnavailable),
        Err(_) => Ok(AuthStatus::Unknown),
    }
}

/// Lists the active account reported by GitHub CLI. Account switching remains
/// managed by `gh auth switch` in Terminal.
pub async fn list_accounts() -> CoreResult<Vec<GhAccount>> {
    match get_auth_status().await? {
        AuthStatus::Authenticated { username, hostname } => Ok(vec![GhAccount {
            username,
            hostname,
            is_active: true,
        }]),
        _ => Ok(Vec::new()),
    }
}

/// Gets repository information for the current repository using the authenticated
/// GitHub CLI. These field names are the ones supported by `gh repo view`.
pub async fn get_repo_info(repo_path: &Path) -> CoreResult<Option<GhRepoInfo>> {
    let result = tokio::process::Command::new("gh")
        .args([
            "repo",
            "view",
            "--json",
            "owner,name,nameWithOwner,visibility,defaultBranchRef,description,url,viewerPermission",
        ])
        .current_dir(repo_path)
        .output()
        .await;

    match result {
        Ok(output) if output.status.success() => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let data: serde_json::Value = match serde_json::from_str(&stdout) {
                Ok(value) => value,
                Err(_) => return Ok(None),
            };
            let owner = data["owner"]["login"].as_str().unwrap_or("").to_string();
            let name = data["name"].as_str().unwrap_or("").to_string();
            let full_name = data["nameWithOwner"].as_str().unwrap_or("").to_string();
            let visibility = data["visibility"].as_str().unwrap_or("PRIVATE");
            let private = visibility.eq_ignore_ascii_case("private");
            let default_branch = data["defaultBranchRef"]["name"].as_str().map(String::from);
            let description = data["description"].as_str().map(String::from);
            let html_url = data["url"].as_str().unwrap_or("").to_string();
            let viewer_permission_str = data["viewerPermission"].as_str().unwrap_or("UNKNOWN");
            let viewer_permission = match viewer_permission_str.to_uppercase().as_str() {
                "ADMIN" => PermissionLevel::Admin,
                "MAINTAIN" => PermissionLevel::Maintain,
                "WRITE" => PermissionLevel::Write,
                "TRIAGE" => PermissionLevel::Triage,
                "READ" => PermissionLevel::Read,
                _ => PermissionLevel::Unknown,
            };

            if !owner.is_empty() && !name.is_empty() && !html_url.is_empty() {
                Ok(Some(GhRepoInfo {
                    owner,
                    name,
                    full_name,
                    private,
                    default_branch,
                    description,
                    html_url,
                    viewer_permission,
                }))
            } else {
                Ok(None)
            }
        }
        Ok(_) => Ok(None),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Ok(None),
    }
}

/// Gets ahead/behind counts for the current branch.
pub async fn get_ahead_behind(
    runner: &GitRunner,
    repo_path: &Path,
) -> CoreResult<(Option<usize>, Option<usize>)> {
    // Get current branch
    let branch_result = runner
        .run_with(
            repo_path,
            &["rev-parse", "--abbrev-ref", "HEAD"],
            RunOptions::default(),
        )
        .await?;

    let current_branch = branch_result.stdout.trim();
    if current_branch == "HEAD" {
        return Ok((None, None));
    }

    // Get upstream branch
    let upstream_result = runner
        .run_with(
            repo_path,
            &[
                "rev-parse",
                "--abbrev-ref",
                &format!("{}@{{u}}", current_branch),
            ],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;

    if upstream_result.exit_code != 0 {
        return Ok((None, None));
    }

    let upstream = upstream_result.stdout.trim();

    // Calculate ahead/behind
    let count_result = runner
        .run_with(
            repo_path,
            &[
                "rev-list",
                "--left-right",
                "--count",
                &format!("{}...{}", upstream, current_branch),
            ],
            RunOptions::default(),
        )
        .await?;

    let counts: Vec<&str> = count_result.stdout.trim().split_whitespace().collect();
    if counts.len() == 2 {
        let behind = counts[0].parse::<usize>().ok();
        let ahead = counts[1].parse::<usize>().ok();
        Ok((ahead, behind))
    } else {
        Ok((None, None))
    }
}

/// Gets Git user configuration.
pub async fn get_git_config(
    runner: &GitRunner,
    repo_path: &Path,
) -> CoreResult<(Option<String>, Option<String>, Option<String>)> {
    let name_result = runner
        .run_with(
            repo_path,
            &["config", "user.name"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;

    let email_result = runner
        .run_with(
            repo_path,
            &["config", "user.email"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;

    let origin_result = runner
        .run_with(
            repo_path,
            &["config", "--show-origin", "user.name"],
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;

    let name = if name_result.exit_code == 0 && !name_result.stdout.trim().is_empty() {
        Some(name_result.stdout.trim().to_string())
    } else {
        None
    };

    let email = if email_result.exit_code == 0 && !email_result.stdout.trim().is_empty() {
        Some(email_result.stdout.trim().to_string())
    } else {
        None
    };

    let config_source = if origin_result.exit_code == 0 {
        let origin = origin_result.stdout.lines().next();
        origin
            .and_then(|line| line.split(':').next())
            .map(String::from)
    } else {
        None
    };

    Ok((name, email, config_source))
}

/// Gets comprehensive GitHub workspace state.
pub async fn get_workspace_state(
    runner: &GitRunner,
    repo_path: &Path,
) -> CoreResult<GitHubWorkspaceState> {
    let gh_cli = check_gh_cli().await?;
    let auth_status = get_auth_status().await;
    let accounts = list_accounts().await;

    // Get remotes
    let remotes = crate::remotes::list(runner, repo_path).await?;
    let has_remote = !remotes.is_empty();
    let remote_urls: Vec<RemoteUrlInfo> = remotes
        .iter()
        .filter_map(|r| parse_remote_url(&r.fetch_url))
        .collect();

    // Get repo info from GitHub CLI
    let repo_info = if has_remote {
        get_repo_info(repo_path).await?
    } else {
        None
    };

    // Get current branch
    let current_branch = runner
        .run_with(
            repo_path,
            &["rev-parse", "--abbrev-ref", "HEAD"],
            RunOptions::default(),
        )
        .await
        .ok()
        .map(|r| {
            let branch = r.stdout.trim();
            if branch == "HEAD" {
                None
            } else {
                Some(branch.to_string())
            }
        })
        .flatten();

    // Get upstream branch
    let upstream_branch = if let Some(ref branch) = current_branch {
        runner
            .run_with(
                repo_path,
                &["rev-parse", "--abbrev-ref", &format!("{}@{{u}}", branch)],
                RunOptions {
                    allow_failure: true,
                    ..Default::default()
                },
            )
            .await
            .ok()
            .and_then(|r| {
                let upstream = r.stdout.trim();
                if upstream.is_empty() || upstream.contains("unknown") {
                    None
                } else {
                    Some(upstream.to_string())
                }
            })
    } else {
        None
    };

    // Get ahead/behind
    let (ahead_count, behind_count) = get_ahead_behind(runner, repo_path).await?;

    // Get Git config
    let (git_user_name, git_user_email, git_config_source) =
        get_git_config(runner, repo_path).await?;

    Ok(GitHubWorkspaceState {
        gh_cli,
        auth_status: auth_status.unwrap_or(AuthStatus::GhUnavailable),
        accounts: accounts?,
        has_remote,
        remote_urls,
        repo_info,
        current_branch,
        upstream_branch,
        ahead_count,
        behind_count,
        git_user_name,
        git_user_email,
        git_config_source,
    })
}

// -----------------------------------------------------------------------------
// GitHub collaboration through the user's local GitHub CLI authentication.
// No Rama OAuth client, client ID, app secret or separately stored token is used.
// -----------------------------------------------------------------------------

async fn gh_output(args: &[String], cwd: Option<&Path>) -> CoreResult<String> {
    let mut command = tokio::process::Command::new("gh");
    command
        .args(args)
        .env("GH_PROMPT_DISABLED", "1")
        .env("GIT_TERMINAL_PROMPT", "0");
    if let Some(path) = cwd {
        command.current_dir(path);
    }
    let output = command.output().await.map_err(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            CoreError::new(ErrorKind::NotAllowed, "GitHub CLI is not installed.").with_actions([
                "Install GitHub CLI (brew install gh)",
                "Run gh auth login in Terminal",
            ])
        } else {
            CoreError::new(ErrorKind::Io, "Could not start GitHub CLI.")
                .with_details(error.to_string())
        }
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let lower = stderr.to_ascii_lowercase();
        let (kind, message) =
            if lower.contains("not logged in") || lower.contains("authentication required") {
                (
                    ErrorKind::Authentication,
                    "GitHub CLI is not authenticated.",
                )
            } else if lower.contains("resource not accessible")
                || lower.contains("http 403")
                || lower.contains("forbidden")
            {
                (
                    ErrorKind::Permission,
                    "GitHub denied this operation for the authenticated account.",
                )
            } else if lower.contains("rate limit") {
                (
                    ErrorKind::RateLimited,
                    "GitHub is rate limiting requests right now.",
                )
            } else {
                (
                    ErrorKind::GitHubApi,
                    "GitHub CLI could not complete the requested operation.",
                )
            };
        return Err(CoreError::new(kind, message)
            .with_details(redact(stderr.trim()))
            .with_actions([
                "Run gh auth status in Terminal",
                "Check repository and organization permissions",
                "Retry the operation",
            ]));
    }

    Ok(String::from_utf8_lossy(&output.stdout).into_owned())
}

async fn gh_json<T: DeserializeOwned>(args: &[String], cwd: Option<&Path>) -> CoreResult<T> {
    let stdout = gh_output(args, cwd).await?;
    serde_json::from_str(&stdout).map_err(|error| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub CLI returned data the app could not understand.",
        )
        .with_details(error.to_string())
    })
}

fn validate_cli_repository(repository: &str) -> CoreResult<(&str, &str)> {
    let Some((owner, name)) = repository.split_once('/') else {
        return Err(CoreError::invalid(
            "Choose a GitHub repository in owner/name format.",
        ));
    };
    if owner.is_empty()
        || name.is_empty()
        || name.contains('/')
        || owner.len() > 39
        || name.len() > 100
        || !owner
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
        || owner.starts_with('-')
        || owner.ends_with('-')
        || name == "."
        || name == ".."
        || name.to_ascii_lowercase().ends_with(".git")
    {
        return Err(CoreError::invalid(
            "That GitHub repository identifier is not valid.",
        ));
    }
    Ok((owner, name))
}

pub async fn current_user() -> CoreResult<Option<crate::github::models::GitHubUser>> {
    match get_auth_status().await? {
        AuthStatus::Authenticated { .. } => {
            let args = vec!["api".to_string(), "user".to_string()];
            gh_json(&args, None).await.map(Some)
        }
        AuthStatus::NotAuthenticated
        | AuthStatus::Expired
        | AuthStatus::GhUnavailable
        | AuthStatus::Unknown => Ok(None),
    }
}

#[derive(Deserialize)]
struct CliBranchRef {
    name: String,
}

#[derive(Deserialize)]
struct CliRepository {
    #[serde(rename = "nameWithOwner")]
    full_name: String,
    url: String,
    description: Option<String>,
    #[serde(rename = "isPrivate")]
    private: bool,
    #[serde(rename = "defaultBranchRef")]
    default_branch_ref: Option<CliBranchRef>,
}

pub async fn list_github_repositories(
) -> CoreResult<Vec<crate::github::collaboration::GitHubRepository>> {
    let args = vec![
        "repo".into(),
        "list".into(),
        "--limit".into(),
        "1000".into(),
        "--json".into(),
        "nameWithOwner,url,description,isPrivate,defaultBranchRef".into(),
    ];
    let rows: Vec<CliRepository> = gh_json(&args, None).await?;
    Ok(rows
        .into_iter()
        .map(|row| crate::github::collaboration::GitHubRepository {
            full_name: row.full_name,
            html_url: row.url,
            description: row.description,
            private: row.private,
            default_branch: row.default_branch_ref.map(|branch| branch.name),
        })
        .collect())
}

#[derive(Deserialize)]
struct CliAuthor {
    login: String,
    #[serde(rename = "avatarUrl")]
    avatar_url: Option<String>,
}

#[derive(Deserialize)]
struct CliLabel {
    name: String,
    color: String,
}

#[derive(Deserialize)]
struct CliIssue {
    number: u64,
    title: String,
    state: String,
    url: String,
    body: Option<String>,
    author: CliAuthor,
    #[serde(default)]
    labels: Vec<CliLabel>,
}

pub async fn list_github_issues(
    repository: &str,
    state: &str,
) -> CoreResult<Vec<crate::github::collaboration::GitHubIssue>> {
    validate_cli_repository(repository)?;
    if !matches!(state, "open" | "closed" | "all") {
        return Err(CoreError::invalid("Choose open, closed or all."));
    }
    let args = vec![
        "issue".into(),
        "list".into(),
        "--repo".into(),
        repository.into(),
        "--state".into(),
        state.into(),
        "--limit".into(),
        "100".into(),
        "--json".into(),
        "number,title,state,url,body,author,labels".into(),
    ];
    let rows: Vec<CliIssue> = gh_json(&args, None).await?;
    Ok(rows
        .into_iter()
        .map(|row| crate::github::collaboration::GitHubIssue {
            number: row.number,
            title: row.title,
            state: row.state.to_ascii_lowercase(),
            html_url: row.url,
            body: row.body,
            user: crate::github::collaboration::IssueAuthor {
                login: row.author.login,
                avatar_url: row.author.avatar_url,
            },
            labels: row
                .labels
                .into_iter()
                .map(|label| crate::github::collaboration::IssueLabel {
                    name: label.name,
                    color: label.color,
                })
                .collect(),
        })
        .collect())
}

#[derive(Deserialize)]
struct CliPullRequest {
    number: u64,
    title: String,
    state: String,
    url: String,
    body: Option<String>,
    author: CliAuthor,
    #[serde(rename = "headRefName")]
    head_ref_name: String,
    #[serde(rename = "headRefOid")]
    head_ref_oid: String,
    #[serde(rename = "baseRefName")]
    base_ref_name: String,
    #[serde(rename = "baseRefOid")]
    base_ref_oid: String,
    #[serde(rename = "isDraft", default)]
    is_draft: bool,
    #[serde(rename = "mergedAt")]
    merged_at: Option<String>,
}

pub async fn list_github_pull_requests(
    repository: &str,
    state: &str,
) -> CoreResult<Vec<crate::github::collaboration::GitHubPullRequest>> {
    validate_cli_repository(repository)?;
    if !matches!(state, "open" | "closed" | "all") {
        return Err(CoreError::invalid("Choose open, closed or all."));
    }
    let args = vec![
        "pr".into(), "list".into(), "--repo".into(), repository.into(),
        "--state".into(), state.into(), "--limit".into(), "100".into(),
        "--json".into(), "number,title,state,url,body,author,headRefName,headRefOid,baseRefName,baseRefOid,isDraft,mergedAt".into(),
    ];
    let rows: Vec<CliPullRequest> = gh_json(&args, None).await?;
    Ok(rows
        .into_iter()
        .map(|row| crate::github::collaboration::GitHubPullRequest {
            number: row.number,
            title: row.title,
            state: row.state.to_ascii_lowercase(),
            html_url: row.url,
            body: row.body,
            user: crate::github::collaboration::IssueAuthor {
                login: row.author.login,
                avatar_url: row.author.avatar_url,
            },
            head: crate::github::collaboration::PullRequestRef {
                ref_name: row.head_ref_name,
                sha: row.head_ref_oid,
            },
            base: crate::github::collaboration::PullRequestRef {
                ref_name: row.base_ref_name,
                sha: row.base_ref_oid,
            },
            draft: row.is_draft,
            merged: row.merged_at.is_some(),
        })
        .collect())
}

pub async fn create_github_issue(
    repository: &str,
    title: &str,
    body: &str,
) -> CoreResult<crate::github::collaboration::CreatedIssue> {
    validate_cli_repository(repository)?;
    if title.trim().is_empty()
        || title.len() > 256
        || title.contains('\0')
        || body.len() > 65_536
        || body.contains('\0')
    {
        return Err(CoreError::invalid(
            "Enter a valid issue title and description.",
        ));
    }
    let (owner, name) = validate_cli_repository(repository)?;
    let mut args = vec![
        "api".into(),
        format!("repos/{owner}/{name}/issues"),
        "--method".into(),
        "POST".into(),
        "--field".into(),
        format!("title={}", title.trim()),
    ];
    if !body.is_empty() {
        args.extend(["--field".into(), format!("body={body}")]);
    }
    gh_json(&args, None).await
}

pub async fn create_github_pull_request(
    repository: &str,
    title: &str,
    head: &str,
    base: &str,
    body: &str,
    draft: bool,
) -> CoreResult<crate::github::collaboration::CreatedPullRequest> {
    validate_cli_repository(repository)?;
    if title.trim().is_empty()
        || title.len() > 256
        || head.trim().is_empty()
        || base.trim().is_empty()
        || head.trim() == base.trim()
        || head
            .chars()
            .any(|character| matches!(character, '\n' | '\r' | '\0'))
        || base
            .chars()
            .any(|character| matches!(character, '\n' | '\r' | '\0'))
        || body.len() > 65_536
        || body.contains('\0')
    {
        return Err(CoreError::invalid(
            "Enter a valid pull request title, branch pair and description.",
        ));
    }
    let (owner, name) = validate_cli_repository(repository)?;
    let mut args = vec![
        "api".into(),
        format!("repos/{owner}/{name}/pulls"),
        "--method".into(),
        "POST".into(),
        "--field".into(),
        format!("title={}", title.trim()),
        "--field".into(),
        format!("head={}", head.trim()),
        "--field".into(),
        format!("base={}", base.trim()),
        "--field".into(),
        format!("draft={draft}"),
    ];
    if !body.is_empty() {
        args.extend(["--field".into(), format!("body={body}")]);
    }
    gh_json(&args, None).await
}

pub async fn list_github_owners() -> CoreResult<(
    crate::github::models::GitHubUser,
    Vec<crate::github::models::Owner>,
)> {
    let user = current_user().await?.ok_or_else(|| {
        CoreError::new(
            ErrorKind::Authentication,
            "GitHub CLI is not authenticated.",
        )
        .with_actions([
            "Run gh auth login in Terminal",
            "Return to Rama and refresh GitHub status",
        ])
    })?;
    let args = vec![
        "api".into(),
        "user/orgs".into(),
        "--paginate".into(),
        "--jq".into(),
        ".[].login".into(),
    ];
    let orgs = gh_output(&args, None).await?;
    let mut owners = vec![crate::github::models::Owner {
        login: user.login.clone(),
        kind: crate::github::models::OwnerKind::User,
    }];
    owners.extend(
        orgs.lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(|login| crate::github::models::Owner {
                login: login.to_string(),
                kind: crate::github::models::OwnerKind::Organization,
            }),
    );
    Ok((user, owners))
}

pub async fn create_github_repository(
    owner: &str,
    owner_is_org: bool,
    name: &str,
    private: bool,
    description: Option<&str>,
) -> CoreResult<crate::github::models::RepoResponse> {
    if owner.is_empty()
        || owner.len() > 39
        || !owner
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-')
        || owner.starts_with('-')
        || owner.ends_with('-')
        || name.trim() != name
        || name.is_empty()
        || name.len() > 100
        || name == "."
        || name == ".."
        || name.to_ascii_lowercase().ends_with(".git")
        || !name
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'-' | b'_'))
        || description.is_some_and(|value| value.len() > 350 || value.contains('\0'))
    {
        return Err(CoreError::invalid(
            "Enter a valid GitHub owner, repository name and description.",
        ));
    }
    let endpoint = if owner_is_org {
        format!("orgs/{owner}/repos")
    } else {
        "user/repos".to_string()
    };
    let mut args = vec![
        "api".into(),
        endpoint,
        "--method".into(),
        "POST".into(),
        "--field".into(),
        format!("name={name}"),
        "--field".into(),
        format!("private={private}"),
        "--field".into(),
        "auto_init=false".into(),
    ];
    if let Some(description) = description.filter(|value| !value.is_empty()) {
        args.extend(["--field".into(), format!("description={description}")]);
    }
    gh_json(&args, None).await.map_err(|error| {
        if error.kind == ErrorKind::Permission {
            error.with_actions([
                "Ask an organization owner whether members can create repositories",
                "Choose your personal account instead",
                "Check gh auth status in Terminal",
            ])
        } else {
            error
        }
    })
}

/// Opens the selected repository in Terminal without invoking a shell.
pub async fn open_terminal(repo_path: &Path) -> CoreResult<()> {
    #[cfg(target_os = "macos")]
    {
        let output = tokio::process::Command::new("open")
            .args(["-a", "Terminal"])
            .arg(repo_path)
            .output()
            .await
            .map_err(CoreError::from)?;
        if output.status.success() {
            Ok(())
        } else {
            Err(CoreError::new(
                ErrorKind::Io,
                "Could not open Terminal for this repository.",
            )
            .with_details(redact(String::from_utf8_lossy(&output.stderr).trim())))
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = repo_path;
        Err(CoreError::new(
            ErrorKind::NotAllowed,
            "Opening the native Terminal is supported by the macOS desktop build.",
        ))
    }
}

#[cfg(test)]
mod remote_url_tests {
    use super::parse_remote_url;

    #[test]
    fn parses_scp_ssh_and_https_github_remotes() {
        let ssh = parse_remote_url("git@github.com:owner/repo.git").unwrap();
        assert_eq!(ssh.hostname, "github.com");
        assert_eq!(ssh.owner, "owner");
        assert_eq!(ssh.repo_name, "repo");
        assert!(ssh.is_ssh);

        let ssh_url = parse_remote_url("ssh://git@github.com/owner/repo.git").unwrap();
        assert_eq!(ssh_url.hostname, "github.com");
        assert_eq!(ssh_url.repo_name, "repo");
        assert!(ssh_url.is_ssh);

        let https = parse_remote_url("https://github.com/owner/repo.git").unwrap();
        assert_eq!(https.hostname, "github.com");
        assert_eq!(https.owner, "owner");
        assert!(!https.is_ssh);
    }

    #[test]
    fn credential_bearing_https_remotes_are_redacted() {
        let remote =
            parse_remote_url("https://user:secret-token@github.com/owner/repo.git").unwrap();
        assert_eq!(remote.hostname, "github.com");
        assert!(!remote.full_url.contains("secret-token"));
    }

    #[test]
    fn rejects_non_github_remote_shapes_without_path_components() {
        assert!(parse_remote_url("file:///tmp/repo").is_none());
        assert!(parse_remote_url("git@github.com:owner").is_none());
        assert!(parse_remote_url("https://github.com/").is_none());
    }
}
