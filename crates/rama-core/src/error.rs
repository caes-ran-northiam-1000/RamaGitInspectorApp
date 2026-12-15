//! Typed, user-facing error model shared by every engine module.
//!
//! The frontend never shows raw Git output as the primary message. Each error
//! carries a plain-language `message`, optional redacted `details`, a list of
//! `suggested_actions`, and whether the state is `recoverable`.

use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ErrorKind {
    NotARepository,
    InvalidInput,
    NotFound,
    NotAllowed,
    GitMissing,
    GitTooOld,
    GitFailed,
    DirtyTree,
    Conflict,
    DivergedHistory,
    HookFailed,
    Authentication,
    Permission,
    Network,
    RemoteRejected,
    RateLimited,
    Cancelled,
    Io,
    #[serde(rename = "github_api")]
    GitHubApi,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CoreError {
    pub kind: ErrorKind,
    pub message: String,
    pub details: Option<String>,
    pub suggested_actions: Vec<String>,
    pub recoverable: bool,
}

pub type CoreResult<T> = Result<T, CoreError>;

impl CoreError {
    pub fn new(kind: ErrorKind, message: impl Into<String>) -> Self {
        Self {
            kind,
            message: message.into(),
            details: None,
            suggested_actions: Vec::new(),
            recoverable: true,
        }
    }

    pub fn invalid(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::InvalidInput, message)
    }

    pub fn not_allowed(message: impl Into<String>) -> Self {
        Self::new(ErrorKind::NotAllowed, message)
    }

    pub fn not_a_repository(path: &str) -> Self {
        Self::new(
            ErrorKind::NotARepository,
            format!("'{path}' is not a Git repository."),
        )
        .with_actions([
            "Choose a folder that contains a .git directory",
            "Initialize a new repository here",
        ])
    }

    pub fn with_details(mut self, details: impl Into<String>) -> Self {
        self.details = Some(details.into());
        self
    }

    pub fn with_actions<I, S>(mut self, actions: I) -> Self
    where
        I: IntoIterator<Item = S>,
        S: Into<String>,
    {
        self.suggested_actions = actions.into_iter().map(Into::into).collect();
        self
    }

    pub fn unrecoverable(mut self) -> Self {
        self.recoverable = false;
        self
    }
}

impl fmt::Display for CoreError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}", self.message)
    }
}

impl std::error::Error for CoreError {}

impl From<std::io::Error> for CoreError {
    fn from(err: std::io::Error) -> Self {
        CoreError::new(ErrorKind::Io, "A file operation failed.").with_details(err.to_string())
    }
}

/// Maps a failed Git invocation to a typed error by recognizing well-known
/// stderr patterns. Raw stderr is attached as redacted details only.
///
/// Pattern matching is case-insensitive and based on Git's stable English
/// messages. The journal records the raw output for anything unrecognized.
pub fn from_git_failure(args: &[String], stderr: &str, exit_code: Option<i32>) -> CoreError {
    let lower = stderr.to_lowercase();
    let subcommand = args
        .iter()
        .find(|a| !a.starts_with('-') && !a.starts_with("--"))
        .map(String::as_str)
        .unwrap_or("");
    let details = Some(crate::redact::redact(stderr.trim()));

    let mut err = if lower.contains("not a git repository") {
        CoreError::new(
            ErrorKind::NotARepository,
            "This folder is not a Git repository.",
        )
        .with_actions(["Choose a folder that contains a .git directory"])
    } else if lower.contains("would be overwritten by checkout")
        || lower.contains("your local changes to the following files would be overwritten")
        || lower.contains("please commit your changes or stash them")
    {
        CoreError::new(
            ErrorKind::DirtyTree,
            "Local changes would be overwritten by this operation.",
        )
        .with_actions([
            "Stash your changes, then try again",
            "Commit your changes first",
            "Cancel",
        ])
    } else if lower.contains("is already checked out at")
        || lower.contains("already used by worktree")
    {
        CoreError::new(
            ErrorKind::Conflict,
            "This branch is already checked out in another worktree.",
        )
        .with_actions([
            "Open the worktree that has it checked out",
            "Use a different branch",
        ])
    } else if lower.contains("hook") && (lower.contains("failed") || lower.contains("rejected")) {
        CoreError::new(
            ErrorKind::HookFailed,
            "A repository hook stopped this operation.",
        )
        .with_actions([
            "Read the hook output below",
            "Fix the reported problem and retry",
        ])
    } else if lower.contains("non-fast-forward") || lower.contains("fetch first") {
        CoreError::new(
            ErrorKind::RemoteRejected,
            "The remote has commits you do not have locally.",
        )
        .with_actions([
            "Fetch, then pull or rebase",
            "Do not force push unless you are sure",
        ])
    } else if lower.contains("gh006") || lower.contains("protected branch") {
        CoreError::new(
            ErrorKind::RemoteRejected,
            "The remote's branch protection rules rejected this push.",
        )
        .with_actions([
            "Open the branch protection rule on GitHub",
            "Push to a different branch",
        ])
    } else if lower.contains("no upstream") || lower.contains("has no upstream branch") {
        CoreError::new(
            ErrorKind::InvalidInput,
            "This branch is not tracking a remote branch.",
        )
        .with_actions(["Set an upstream branch", "Push with 'set upstream'"])
    } else if lower.contains("detached head") {
        CoreError::new(
            ErrorKind::InvalidInput,
            "HEAD is detached, so new commits are not on a branch.",
        )
        .with_actions(["Create a branch here"])
    } else if lower.contains("could not resolve host") {
        CoreError::new(ErrorKind::Network, "The server name could not be resolved.")
            .with_actions(["Check your internet connection", "Check the remote URL"])
    } else if lower.contains("ssl") || lower.contains("certificate") {
        CoreError::new(
            ErrorKind::Network,
            "A secure connection could not be verified.",
        )
        .with_actions([
            "Check the remote URL and your network or VPN",
            "Check the system certificate settings",
        ])
    } else if lower.contains("timed out") || lower.contains("connection refused") {
        CoreError::new(ErrorKind::Network, "The remote did not respond.")
            .with_actions(["Retry the operation", "Check your network connection"])
    } else if lower.contains("permission denied (publickey)") {
        CoreError::new(
            ErrorKind::Authentication,
            "SSH could not authenticate with your key.",
        )
        .with_actions([
            "Check that your key is loaded in ssh-agent",
            "Check the key registered with the host",
        ])
    } else if lower.contains("authentication failed")
        || lower.contains("could not read username")
        || lower.contains("invalid username or password")
    {
        CoreError::new(ErrorKind::Authentication, "Authentication failed.").with_actions([
            "Check your credential helper or sign in again",
            "Check that your token has the required access",
        ])
    } else if lower.contains("permission to") && lower.contains("denied") || lower.contains("403") {
        CoreError::new(
            ErrorKind::Permission,
            "You do not have permission for this remote.",
        )
        .with_actions(["Check your access to the repository"])
    } else if lower.contains("rate limit") {
        CoreError::new(
            ErrorKind::RateLimited,
            "The server is rate limiting requests.",
        )
        .with_actions(["Wait a few minutes and retry"])
    } else if lower.contains("nothing to commit") {
        CoreError::invalid("There is nothing to commit.").with_actions(["Stage some changes first"])
    } else if lower.contains("unmerged")
        || lower.contains("resolve all conflicts")
        || lower.contains("fix conflicts")
    {
        CoreError::new(ErrorKind::Conflict, "There are unresolved conflicts.")
            .with_actions(["Resolve the conflicts, then stage the files"])
    } else {
        let code = exit_code
            .map(|c| format!(" (exit code {c})"))
            .unwrap_or_default();
        CoreError::new(
            ErrorKind::GitFailed,
            format!("Git could not complete 'git {subcommand}'{code}."),
        )
        .with_actions(["Show the details and try again"])
    };
    err.details = details;
    err
}
