//! Request and response shapes for the parts of the GitHub API the app uses.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct GitHubUser {
    pub login: String,
    pub id: u64,
    pub name: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, Copy, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum OwnerKind {
    User,
    Organization,
}

/// A place a repository can be created: the user's account or an organization.
#[derive(Debug, Clone, Deserialize, Serialize, PartialEq, Eq)]
pub struct Owner {
    pub login: String,
    pub kind: OwnerKind,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct RepoResponse {
    pub full_name: String,
    pub html_url: String,
    pub clone_url: String,
    pub ssh_url: String,
    pub default_branch: Option<String>,
    pub private: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CreateRepoBody<'a> {
    pub name: &'a str,
    pub private: bool,
    pub description: Option<&'a str>,
    /// Always false. The migration never adds an unrelated initial commit.
    pub auto_init: bool,
}

#[derive(Debug, Clone, Deserialize, Serialize, PartialEq)]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum DevicePoll {
    Pending,
    SlowDown { interval: u64 },
    Expired,
    Denied,
    Token(String),
}

#[derive(Debug, Deserialize)]
pub(crate) struct OAuthTokenResponse {
    pub access_token: Option<String>,
    pub error: Option<String>,
    pub interval: Option<u64>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ApiErrorBody {
    pub message: Option<String>,
    #[serde(default)]
    pub errors: Vec<ApiFieldError>,
}

#[derive(Debug, Deserialize)]
pub(crate) struct ApiFieldError {
    pub message: Option<String>,
}
