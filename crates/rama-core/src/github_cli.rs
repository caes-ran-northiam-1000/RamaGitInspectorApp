//! GitHub CLI integration using the `gh` command-line tool.
//!
//! This module provides functions to detect GitHub CLI, inspect authentication
//! status, manage accounts, and inspect repository information using the GitHub CLI.

use crate::error::CoreResult;
use crate::runner::{GitRunner, RunOptions};
use serde::{Deserialize, Serialize};
use std::path::Path;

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
    Authenticated {
        username: String,
        hostname: String,
    },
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
    let result = std::process::Command::new("gh")
        .arg("--version")
        .output();

    match result {
        Ok(output) => {
            if output.status.success() {
                let version_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
                // Extract version number from "gh version 2.x.x"
                let version = version_str.split_whitespace().nth(2).map(|s| s.to_string());
                Ok(GhCliInfo {
                    installed: true,
                    version,
                    executable_path: which::which("gh").ok().and_then(|p| p.to_str().map(String::from)),
                    accessible: true,
                })
            } else {
                Ok(GhCliInfo {
                    installed: true,
                    version: None,
                    executable_path: which::which("gh").ok().and_then(|p| p.to_str().map(String::from)),
                    accessible: false,
                })
            }
        }
        Err(_) => Ok(GhCliInfo {
            installed: false,
            version: None,
            executable_path: None,
            accessible: false,
        }),
    }
}

/// Gets the current GitHub authentication status.
pub async fn get_auth_status() -> CoreResult<AuthStatus> {
    let result = std::process::Command::new("gh")
        .args(["auth", "status"])
        .output();

    match result {
        Ok(output) => {
            let stdout = String::from_utf8_lossy(&output.stdout);
            let stderr = String::from_utf8_lossy(&output.stderr);

            if output.status.success() {
                // Parse the output to extract username and hostname
                // Format: "Logged in to github.com as username (keyring)"
                let username = stdout
                    .lines()
                    .find(|l| l.contains("Logged in"))
                    .and_then(|l| {
                        l.split(" as ")
                            .nth(1)
                            .and_then(|s| s.split_whitespace().next())
                            .map(String::from)
                    });

                let hostname = stdout
                    .lines()
                    .find(|l| l.contains("Logged in"))
                    .and_then(|l| {
                        l.split(" to ")
                            .nth(1)
                            .and_then(|s| s.split_whitespace().next())
                            .map(String::from)
                    });

                if let (Some(username), Some(hostname)) = (username, hostname) {
                    Ok(AuthStatus::Authenticated { username, hostname })
                } else {
                    Ok(AuthStatus::Unknown)
                }
            } else if stderr.contains("not logged in") {
                Ok(AuthStatus::NotAuthenticated)
            } else if stderr.contains("expired") {
                Ok(AuthStatus::Expired)
            } else {
                Ok(AuthStatus::GhUnavailable)
            }
        }
        Err(_) => Ok(AuthStatus::GhUnavailable),
    }
}

/// Lists all authenticated GitHub accounts.
pub async fn list_accounts() -> CoreResult<Vec<GhAccount>> {
    let result = std::process::Command::new("gh")
        .args(["auth", "status", "--show-accounts"])
        .output();

    match result {
        Ok(output) => {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                let mut accounts = Vec::new();

                // Parse account list
                for line in stdout.lines() {
                    if line.contains("@") {
                        let parts: Vec<&str> = line.split_whitespace().collect();
                        if parts.len() >= 2 {
                            let username = parts[0].to_string();
                            let hostname = parts[1].trim_end_matches(')').to_string();
                            let is_active = line.contains("*");
                            accounts.push(GhAccount {
                                username,
                                hostname,
                                is_active,
                            });
                        }
                    }
                }

                Ok(accounts)
            } else {
                Ok(Vec::new())
            }
        }
        Err(_) => Ok(Vec::new()),
    }
}

/// Gets repository information for the current repository using GitHub CLI.
pub async fn get_repo_info(repo_path: &Path) -> CoreResult<Option<GhRepoInfo>> {
    let result = std::process::Command::new("gh")
        .args(["repo", "view", "--json", "owner,name,full_name,private,defaultBranch,description,htmlUrl,viewerPermission"])
        .current_dir(repo_path)
        .output();

    match result {
        Ok(output) => {
            if output.status.success() {
                let stdout = String::from_utf8_lossy(&output.stdout);
                if let Ok(data) = serde_json::from_str::<serde_json::Value>(&stdout) {
                    let owner = data["owner"]["login"].as_str().unwrap_or("").to_string();
                    let name = data["name"].as_str().unwrap_or("").to_string();
                    let full_name = data["full_name"].as_str().unwrap_or("").to_string();
                    let private = data["private"].as_bool().unwrap_or(false);
                    let default_branch = data["defaultBranch"].as_str().map(String::from);
                    let description = data["description"].as_str().map(String::from);
                    let html_url = data["htmlUrl"].as_str().unwrap_or("").to_string();
                    let viewer_permission_str = data["viewerPermission"].as_str().unwrap_or("UNKNOWN");
                    let viewer_permission = match viewer_permission_str.to_uppercase().as_str() {
                        "ADMIN" => PermissionLevel::Admin,
                        "MAINTAIN" => PermissionLevel::Maintain,
                        "WRITE" => PermissionLevel::Write,
                        "TRIAGE" => PermissionLevel::Triage,
                        "READ" => PermissionLevel::Read,
                        _ => PermissionLevel::Unknown,
                    };

                    if !owner.is_empty() && !name.is_empty() {
                        return Ok(Some(GhRepoInfo {
                            owner,
                            name,
                            full_name,
                            private,
                            default_branch,
                            description,
                            html_url,
                            viewer_permission,
                        }));
                    }
                }
            }
            Ok(None)
        }
        Err(_) => Ok(None),
    }
}

/// Parses a Git remote URL to extract GitHub repository information.
pub fn parse_remote_url(url: &str) -> Option<RemoteUrlInfo> {
    // Handle SSH format: git@github.com:owner/repo.git
    if url.starts_with("git@") {
        let rest = url.strip_prefix("git@")?;
        let (hostname, path) = rest.split_once(':')?;
        let path = path.strip_suffix(".git").unwrap_or(path);
        let (owner, repo_name) = path.split_once('/')?;
        return Some(RemoteUrlInfo {
            hostname: hostname.to_string(),
            owner: owner.to_string(),
            repo_name: repo_name.to_string(),
            is_ssh: true,
            full_url: url.to_string(),
        });
    }

    // Handle HTTPS format: https://github.com/owner/repo.git
    if url.starts_with("https://") {
        let rest = url.strip_prefix("https://")?;
        let (hostname, path) = rest.split_once('/')?;
        let path = path.strip_suffix(".git").unwrap_or(path);
        let (owner, repo_name) = path.split_once('/')?;
        return Some(RemoteUrlInfo {
            hostname: hostname.to_string(),
            owner: owner.to_string(),
            repo_name: repo_name.to_string(),
            is_ssh: false,
            full_url: url.to_string(),
        });
    }

    None
}

/// Gets ahead/behind counts for the current branch.
pub async fn get_ahead_behind(runner: &GitRunner, repo_path: &Path) -> CoreResult<(Option<usize>, Option<usize>)> {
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
            &["rev-parse", "--abbrev-ref", &format!("{}@{{u}}", current_branch)],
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
            &["rev-list", "--left-right", "--count", &format!("{}...{}", upstream, current_branch)],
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
pub async fn get_git_config(runner: &GitRunner, repo_path: &Path) -> CoreResult<(Option<String>, Option<String>, Option<String>)> {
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
        origin.and_then(|line| line.split(':').next()).map(String::from)
    } else {
        None
    };

    Ok((name, email, config_source))
}

/// Gets comprehensive GitHub workspace state.
pub async fn get_workspace_state(runner: &GitRunner, repo_path: &Path) -> CoreResult<GitHubWorkspaceState> {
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
            if branch == "HEAD" { None } else { Some(branch.to_string()) }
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
                if upstream.is_empty() || upstream.contains("unknown") { None } else { Some(upstream.to_string()) }
            })
    } else {
        None
    };

    // Get ahead/behind
    let (ahead_count, behind_count) = get_ahead_behind(runner, repo_path).await?;

    // Get Git config
    let (git_user_name, git_user_email, git_config_source) = get_git_config(runner, repo_path).await?;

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
