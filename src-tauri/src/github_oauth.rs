//! GitHub OAuth Device Flow and authenticated REST operations.
//!
//! OAuth exchanges and every authenticated API request happen in Rust. Tokens
//! are handed to the Keychain adapter and are never serialized to the frontend.

use crate::github_auth;
use rama_core::github::models::GitHubUser;
use rama_core::{CoreError, CoreResult, ErrorKind};
use reqwest::header::{ACCEPT, LINK};
use reqwest::{Client, Response, StatusCode};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::process::Command;
use tokio::sync::Mutex;

const CLIENT_ID: &str = "Ov23lisfhYFjgHWWN0OO";
const DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
const TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const API_BASE: &str = "https://api.github.com";
const DEVICE_SCOPE: &str = "repo read:user workflow offline_access";
const API_VERSION: &str = "2022-11-28";

// GitHub refresh tokens rotate on use. Serialize validation/refresh, login token
// replacement and logout so concurrent API calls cannot invalidate each other's
// refresh-token state in Keychain.
static AUTH_CHECK_LOCK: Mutex<()> = Mutex::const_new(());

fn http_client() -> CoreResult<Client> {
    Client::builder()
        .user_agent(concat!("Rama-Git-Inspector/", env!("CARGO_PKG_VERSION")))
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not initialize the GitHub connection.",
            )
            .with_details(error.to_string())
        })
}

fn api_error(status: StatusCode, message: &str) -> CoreError {
    let is_rate_limited = status == StatusCode::TOO_MANY_REQUESTS
        || (status == StatusCode::FORBIDDEN && message.to_ascii_lowercase().contains("rate limit"));
    let (kind, public_message) = if is_rate_limited {
        (
            ErrorKind::RateLimited,
            "GitHub is rate limiting requests. Try again shortly.",
        )
    } else {
        match status {
            StatusCode::UNAUTHORIZED => (
                ErrorKind::Authentication,
                "GitHub authorization has expired or is invalid.",
            ),
            StatusCode::FORBIDDEN => (
                ErrorKind::Permission,
                "GitHub denied this operation for the authenticated account.",
            ),
            StatusCode::NOT_FOUND => (
                ErrorKind::NotFound,
                "The requested GitHub resource was not found.",
            ),
            StatusCode::UNPROCESSABLE_ENTITY => (
                ErrorKind::InvalidInput,
                "GitHub could not accept the requested change.",
            ),
            code if code.is_server_error() => {
                (ErrorKind::Network, "GitHub is temporarily unavailable.")
            }
            _ => (
                ErrorKind::GitHubApi,
                "GitHub could not complete the request.",
            ),
        }
    };
    CoreError::new(kind, public_message)
        .with_details(format!(
            "HTTP {}: {}",
            status.as_u16(),
            message.chars().take(600).collect::<String>()
        ))
        .with_actions([
            "Refresh GitHub data and retry",
            "Check the account's repository and organization permissions",
        ])
}

async fn response_json<T: DeserializeOwned>(response: Response) -> CoreResult<T> {
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        let message = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|value| {
                value
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_else(|| "GitHub returned an unsuccessful response.".to_string());
        return Err(api_error(status, &message));
    }
    response.json::<T>().await.map_err(|error| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned data Rama could not read.",
        )
        .with_details(error.to_string())
    })
}

fn api_get(client: &Client, token: &str, path: &str) -> reqwest::RequestBuilder {
    client
        .get(format!("{API_BASE}{path}"))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
}

async fn api_get_pages<T: DeserializeOwned>(
    client: &Client,
    token: &str,
    initial_url: String,
) -> CoreResult<Vec<T>> {
    let mut next = Some(initial_url);
    let mut rows = Vec::new();
    let mut pages = 0_u8;
    while let Some(url) = next.take() {
        pages += 1;
        let response = client
            .get(&url)
            .bearer_auth(token)
            .header(ACCEPT, "application/vnd.github+json")
            .header("X-GitHub-Api-Version", API_VERSION)
            .send()
            .await
            .map_err(|error| {
                CoreError::new(ErrorKind::Network, "Could not load GitHub data.")
                    .with_details(error.to_string())
            })?;
        next = response
            .headers()
            .get(LINK)
            .and_then(|value| value.to_str().ok())
            .and_then(next_link)
            .filter(|link| link.starts_with("https://api.github.com/"));
        let mut page: Vec<T> = response_json(response).await?;
        rows.append(&mut page);
        if pages >= 50 && next.is_some() {
            return Err(CoreError::invalid(
                "This GitHub result set exceeds Rama's 5,000-item pagination limit. Refine the repository or filter the result.",
            ));
        }
    }
    Ok(rows)
}

fn next_link(header: &str) -> Option<String> {
    header.split(',').find_map(|part| {
        if !part.contains("rel=\"next\"") {
            return None;
        }
        let start = part.find('<')? + 1;
        let end = part[start..].find('>')? + start;
        Some(part[start..end].to_string())
    })
}

fn validate_owner_repo(owner: &str, repo: &str) -> CoreResult<()> {
    let valid_segment = |value: &str| {
        !value.is_empty()
            && value.len() <= 100
            && value != "."
            && value != ".."
            && value
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
    };
    if !valid_segment(owner) || !valid_segment(repo) {
        return Err(CoreError::invalid(
            "Choose a valid GitHub owner and repository.",
        ));
    }
    Ok(())
}

async fn authenticated_token() -> CoreResult<String> {
    // Validate on each cloud operation so an expired OAuth token is refreshed
    // before the requested API action. The raw token remains inside Rust.
    if check_auth().await?.is_none() {
        return Err(CoreError::new(
            ErrorKind::Authentication,
            "Connect a GitHub account to use cloud operations.",
        )
        .with_actions(["Use Connect GitHub Account in the GitHub tab"]));
    }
    github_auth::access_token()?.ok_or_else(|| {
        CoreError::new(
            ErrorKind::Authentication,
            "GitHub authorization is no longer available in Keychain.",
        )
        .with_actions(["Reconnect the GitHub account in the GitHub tab"])
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct DeviceFlowResponse {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[derive(Debug, Deserialize)]
struct DeviceFlowWire {
    device_code: String,
    user_code: String,
    #[serde(default)]
    verification_uri: Option<String>,
    expires_in: u64,
    #[serde(default = "default_poll_interval")]
    interval: u64,
}

fn default_poll_interval() -> u64 {
    5
}

#[derive(Debug, Deserialize)]
struct TokenWire {
    access_token: Option<String>,
    refresh_token: Option<String>,
    error: Option<String>,
    error_description: Option<String>,
}

pub async fn start_device_flow() -> CoreResult<DeviceFlowResponse> {
    let client = http_client()?;
    let response = client
        .post(DEVICE_CODE_URL)
        .header(ACCEPT, "application/json")
        .form(&[("client_id", CLIENT_ID), ("scope", DEVICE_SCOPE)])
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not start GitHub device authorization.",
            )
            .with_details(error.to_string())
        })?;
    let status = response.status();
    let body: Value = response.json().await.map_err(|error| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned an invalid device authorization response.",
        )
        .with_details(error.to_string())
    })?;
    if let Some(oauth_error) = body.get("error").and_then(Value::as_str) {
        if oauth_error == "device_flow_disabled" {
            return Err(CoreError::new(
                ErrorKind::NotAllowed,
                "Device Flow is not enabled for the GitHub OAuth application.",
            )
            .with_actions(["Enable Device Flow in the GitHub OAuth App settings"]));
        }
        let description = body
            .get("error_description")
            .and_then(Value::as_str)
            .unwrap_or("GitHub could not start device authorization.");
        return Err(CoreError::new(
            ErrorKind::Authentication,
            "GitHub could not start device authorization.",
        )
        .with_details(description.to_string())
        .with_actions(["Check the OAuth App settings and try again"]));
    }
    if !status.is_success() {
        let message = body
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("GitHub rejected the device authorization request.");
        return Err(api_error(status, message));
    }
    let wire: DeviceFlowWire = serde_json::from_value(body).map_err(|error| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned an invalid device authorization response.",
        )
        .with_details(error.to_string())
    })?;
    if wire.device_code.len() < 16
        || wire.device_code.len() > 256
        || !wire
            .device_code
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric())
        || wire.user_code.len() > 32
        || wire.expires_in == 0
    {
        return Err(CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned an invalid device authorization code.",
        ));
    }
    let verification_uri = wire
        .verification_uri
        .unwrap_or_else(|| "https://github.com/login/device".to_string());
    if verification_uri != "https://github.com/login/device" {
        return Err(CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned an unexpected device verification address.",
        ));
    }
    Ok(DeviceFlowResponse {
        device_code: wire.device_code,
        user_code: wire.user_code,
        verification_uri,
        expires_in: wire.expires_in.min(1800),
        interval: wire.interval.clamp(1, 900),
    })
}

pub async fn poll_device_flow(
    device_code: &str,
    requested_interval: u64,
    requested_expires_in: u64,
) -> CoreResult<GitHubUser> {
    if device_code.len() < 16
        || device_code.len() > 256
        || !device_code.bytes().all(|byte| byte.is_ascii_alphanumeric())
    {
        return Err(CoreError::invalid(
            "The GitHub device authorization code is invalid.",
        ));
    }
    let client = http_client()?;
    let interval = requested_interval.clamp(1, 900);
    let expires_in = requested_expires_in.clamp(1, 1800);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(expires_in);
    let mut poll_interval = interval;

    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return Err(CoreError::new(
                ErrorKind::Authentication,
                "The GitHub device code expired before authorization completed.",
            )
            .with_actions(["Start a new GitHub device authorization"]));
        }
        tokio::time::sleep(Duration::from_secs(poll_interval).min(remaining)).await;
        if tokio::time::Instant::now() >= deadline {
            continue;
        }
        let response = client
            .post(TOKEN_URL)
            .header(ACCEPT, "application/json")
            .form(&[
                ("client_id", CLIENT_ID),
                ("device_code", device_code),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ])
            .send()
            .await
            .map_err(|error| {
                CoreError::new(
                    ErrorKind::Network,
                    "Could not check GitHub device authorization.",
                )
                .with_details(error.to_string())
            })?;
        let status = response.status();
        if !status.is_success() {
            return Err(api_error(
                status,
                "GitHub could not complete device authorization.",
            ));
        }
        let result: TokenWire = response.json().await.map_err(|error| {
            CoreError::new(
                ErrorKind::GitHubApi,
                "GitHub returned an invalid device-token response.",
            )
            .with_details(error.to_string())
        })?;
        if let Some(token) = result.access_token.filter(|value| !value.is_empty()) {
            // Verify the token and account before persisting credentials.
            let user = user_with_token(&client, &token).await?;
            let _guard = AUTH_CHECK_LOCK.lock().await;
            github_auth::store_tokens(&token, result.refresh_token.as_deref())?;
            return Ok(user);
        }
        match result.error.as_deref() {
            Some("authorization_pending") => continue,
            Some("slow_down") => {
                poll_interval = poll_interval.saturating_add(5).min(900);
            }
            Some("access_denied") => {
                return Err(CoreError::new(
                    ErrorKind::Authentication,
                    "GitHub authorization was denied.",
                ));
            }
            Some("expired_token") | Some("incorrect_device_code") => {
                return Err(CoreError::new(
                    ErrorKind::Authentication,
                    "The GitHub device code expired or is no longer valid.",
                )
                .with_actions(["Start a new GitHub device authorization"]));
            }
            Some("device_flow_disabled") => {
                return Err(CoreError::new(
                    ErrorKind::NotAllowed,
                    "Device Flow is not enabled for the GitHub OAuth application.",
                )
                .with_actions(["Enable Device Flow in the GitHub app settings"]));
            }
            Some(error) => {
                return Err(CoreError::new(
                    ErrorKind::Authentication,
                    "GitHub could not complete device authorization.",
                )
                .with_details(
                    result
                        .error_description
                        .unwrap_or_else(|| error.to_string()),
                ));
            }
            None => {
                return Err(CoreError::new(
                    ErrorKind::Authentication,
                    "GitHub did not return an access token.",
                ));
            }
        }
    }
}

async fn user_with_token(client: &Client, token: &str) -> CoreResult<GitHubUser> {
    let response = api_get(client, token, "/user")
        .send()
        .await
        .map_err(|error| {
            CoreError::new(ErrorKind::Network, "Could not verify the GitHub account.")
                .with_details(error.to_string())
        })?;
    response_json(response).await
}

async fn refresh_access_token(client: &Client) -> CoreResult<Option<String>> {
    let Some(refresh) = github_auth::refresh_token()? else {
        return Ok(None);
    };
    let response = client
        .post(TOKEN_URL)
        .header(ACCEPT, "application/json")
        .form(&[
            ("client_id", CLIENT_ID),
            ("grant_type", "refresh_token"),
            ("refresh_token", refresh.as_str()),
        ])
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not refresh GitHub authorization.",
            )
            .with_details(error.to_string())
        })?;
    let status = response.status();
    if !status.is_success() {
        let body = response.text().await.unwrap_or_default();
        let wire = serde_json::from_str::<TokenWire>(&body).ok();
        let oauth_error = wire.as_ref().and_then(|value| value.error.as_deref());
        if status == StatusCode::BAD_REQUEST
            && matches!(oauth_error, Some("bad_refresh_token" | "invalid_grant"))
        {
            return Ok(None);
        }
        let message = wire
            .and_then(|value| value.error_description.or(value.error))
            .unwrap_or_else(|| "GitHub could not refresh the OAuth session.".to_string());
        return Err(api_error(status, &message));
    }
    let result: TokenWire = response.json().await.map_err(|error| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned an invalid refresh response.",
        )
        .with_details(error.to_string())
    })?;
    let Some(access) = result.access_token.filter(|value| !value.is_empty()) else {
        return Ok(None);
    };
    github_auth::store_tokens(&access, result.refresh_token.as_deref())?;
    Ok(Some(access))
}

pub async fn check_auth() -> CoreResult<Option<GitHubUser>> {
    let _guard = AUTH_CHECK_LOCK.lock().await;
    let Some(token) = github_auth::access_token()? else {
        return Ok(None);
    };
    let client = http_client()?;
    match user_with_token(&client, &token).await {
        Ok(user) => Ok(Some(user)),
        Err(error) if error.kind == ErrorKind::Authentication => {
            if let Some(refreshed) = refresh_access_token(&client).await? {
                match user_with_token(&client, &refreshed).await {
                    Ok(user) => Ok(Some(user)),
                    Err(second) if second.kind == ErrorKind::Authentication => {
                        github_auth::logout()?;
                        Ok(None)
                    }
                    Err(second) => Err(second),
                }
            } else {
                github_auth::logout()?;
                Ok(None)
            }
        }
        Err(error) => Err(error),
    }
}

/// Prepares the per-process Git askpass environment for a GitHub HTTPS URL.
/// Validate and refresh the Keychain session before Git starts. The child helper
/// still reads the token directly from Keychain and receives no token argument
/// or environment variable.
pub async fn git_askpass_env_for_url(url: &str) -> CoreResult<Vec<(String, String)>> {
    if !github_auth::is_github_https_remote(url) || github_auth::access_token()?.is_none() {
        return Ok(Vec::new());
    }
    if check_auth().await?.is_none() {
        return Ok(Vec::new());
    }
    github_auth::git_askpass_env_for_url(url)
}

pub async fn logout() -> CoreResult<()> {
    let _guard = AUTH_CHECK_LOCK.lock().await;
    github_auth::logout()
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubRepository {
    pub name: String,
    pub full_name: String,
    pub owner: String,
    pub private: bool,
    pub description: Option<String>,
    pub default_branch: Option<String>,
    pub clone_url: String,
    pub html_url: String,
    pub updated_at: String,
    pub open_issues_count: u64,
}

#[derive(Debug, Deserialize)]
struct RepositoryWire {
    name: String,
    full_name: String,
    owner: ActorWire,
    private: bool,
    description: Option<String>,
    default_branch: Option<String>,
    clone_url: String,
    html_url: String,
    updated_at: String,
    #[serde(default)]
    open_issues_count: u64,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ActorWire {
    login: String,
    #[serde(default)]
    avatar_url: Option<String>,
}

impl From<RepositoryWire> for GitHubRepository {
    fn from(repo: RepositoryWire) -> Self {
        Self {
            name: repo.name,
            full_name: repo.full_name,
            owner: repo.owner.login,
            private: repo.private,
            description: repo.description,
            default_branch: repo.default_branch,
            clone_url: repo.clone_url,
            html_url: repo.html_url,
            updated_at: repo.updated_at,
            open_issues_count: repo.open_issues_count,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct GitHubRepositoryPermissions {
    #[serde(default)]
    pub admin: bool,
    #[serde(default)]
    pub maintain: bool,
    #[serde(default)]
    pub push: bool,
    #[serde(default)]
    pub triage: bool,
    #[serde(default)]
    pub pull: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubRepositoryAccess {
    pub full_name: String,
    pub default_branch: Option<String>,
    pub archived: bool,
    pub permissions: GitHubRepositoryPermissions,
}

#[derive(Debug, Deserialize)]
struct RepositoryAccessWire {
    full_name: String,
    default_branch: Option<String>,
    #[serde(default)]
    archived: bool,
    permissions: Option<GitHubRepositoryPermissions>,
}

pub async fn repository_access(owner: &str, repo: &str) -> CoreResult<GitHubRepositoryAccess> {
    validate_owner_repo(owner, repo)?;
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = api_get(&client, &token, &format!("/repos/{owner}/{repo}"))
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not inspect repository permissions.",
            )
            .with_details(error.to_string())
        })?;
    let wire: RepositoryAccessWire = response_json(response).await?;
    Ok(GitHubRepositoryAccess {
        full_name: wire.full_name,
        default_branch: wire.default_branch,
        archived: wire.archived,
        permissions: wire.permissions.unwrap_or_default(),
    })
}

pub async fn list_repositories() -> CoreResult<Vec<GitHubRepository>> {
    let token = authenticated_token().await?;
    let client = http_client()?;
    let rows: Vec<RepositoryWire> = api_get_pages(
        &client,
        &token,
        format!("{API_BASE}/user/repos?affiliation=owner%2Ccollaborator%2Corganization_member&sort=updated&per_page=100"),
    )
    .await?;
    Ok(rows.into_iter().map(Into::into).collect())
}

pub async fn create_repository(
    name: &str,
    description: Option<&str>,
    is_private: bool,
) -> CoreResult<GitHubRepository> {
    let name = name.trim();
    if name.is_empty()
        || name.len() > 100
        || name == "."
        || name == ".."
        || !name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.'))
        || description.is_some_and(|value| value.len() > 350 || value.contains('\0'))
    {
        return Err(CoreError::invalid(
            "Enter a valid GitHub repository name and description.",
        ));
    }
    #[derive(Serialize)]
    struct Request<'a> {
        name: &'a str,
        description: Option<&'a str>,
        private: bool,
        auto_init: bool,
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!("{API_BASE}/user/repos"))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request {
            name,
            description,
            private: is_private,
            auto_init: false,
        })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not create the GitHub repository.",
            )
            .with_details(error.to_string())
        })?;
    let repo: RepositoryWire = response_json(response).await?;
    Ok(repo.into())
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubPullRequest {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub html_url: String,
    pub body: Option<String>,
    pub user: ActorWire,
    pub head: PullRequestRef,
    pub base: PullRequestRef,
    pub draft: bool,
    pub merged: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct PullRequestRef {
    #[serde(rename = "ref")]
    pub ref_name: String,
    pub sha: String,
}

#[derive(Debug, Deserialize)]
struct PullRequestWire {
    number: u64,
    title: String,
    state: String,
    html_url: String,
    body: Option<String>,
    user: ActorWire,
    head: PullRequestRefWire,
    base: PullRequestRefWire,
    #[serde(default)]
    draft: bool,
    merged_at: Option<String>,
    created_at: String,
}

#[derive(Debug, Deserialize)]
struct PullRequestRefWire {
    #[serde(rename = "ref")]
    ref_name: String,
    sha: String,
}

impl From<PullRequestRefWire> for PullRequestRef {
    fn from(value: PullRequestRefWire) -> Self {
        Self {
            ref_name: value.ref_name,
            sha: value.sha,
        }
    }
}

impl From<PullRequestWire> for GitHubPullRequest {
    fn from(pr: PullRequestWire) -> Self {
        Self {
            number: pr.number,
            title: pr.title,
            state: pr.state,
            html_url: pr.html_url,
            body: pr.body,
            user: pr.user,
            head: pr.head.into(),
            base: pr.base.into(),
            draft: pr.draft,
            merged: pr.merged_at.is_some(),
            created_at: pr.created_at,
        }
    }
}

pub async fn list_pull_requests(
    owner: &str,
    repo: &str,
    state: &str,
) -> CoreResult<Vec<GitHubPullRequest>> {
    validate_owner_repo(owner, repo)?;
    if !matches!(state, "open" | "closed" | "all") {
        return Err(CoreError::invalid(
            "Choose open, closed or all for pull-request state.",
        ));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let rows: Vec<PullRequestWire> = api_get_pages(
        &client,
        &token,
        format!("{API_BASE}/repos/{owner}/{repo}/pulls?state={state}&sort=updated&direction=desc&per_page=100"),
    )
    .await?;
    Ok(rows.into_iter().map(Into::into).collect())
}

pub async fn create_pull_request(
    owner: &str,
    repo: &str,
    title: &str,
    body: &str,
    head: &str,
    base: &str,
    draft: bool,
) -> CoreResult<GitHubPullRequest> {
    validate_owner_repo(owner, repo)?;
    if title.trim().is_empty()
        || title.len() > 256
        || head.trim().is_empty()
        || base.trim().is_empty()
        || head.trim() == base.trim()
        || head.chars().any(char::is_control)
        || base.chars().any(char::is_control)
        || body.len() > 65_536
    {
        return Err(CoreError::invalid(
            "Enter a valid title, description and head/base branch pair.",
        ));
    }
    #[derive(Serialize)]
    struct Request<'a> {
        title: &'a str,
        body: &'a str,
        head: &'a str,
        base: &'a str,
        draft: bool,
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!("{API_BASE}/repos/{owner}/{repo}/pulls"))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request {
            title: title.trim(),
            body,
            head: head.trim(),
            base: base.trim(),
            draft,
        })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not create the GitHub pull request.",
            )
            .with_details(error.to_string())
        })?;
    let pr: PullRequestWire = response_json(response).await?;
    Ok(pr.into())
}

#[derive(Debug, Clone, Serialize)]
pub struct MergeResult {
    pub sha: String,
    pub merged: bool,
    pub message: String,
}

pub async fn merge_pull_request(
    owner: &str,
    repo: &str,
    number: u64,
    merge_method: &str,
    commit_title: Option<&str>,
) -> CoreResult<MergeResult> {
    validate_owner_repo(owner, repo)?;
    if number == 0 || !matches!(merge_method, "merge" | "squash" | "rebase") {
        return Err(CoreError::invalid(
            "Choose a valid pull request and merge method.",
        ));
    }
    #[derive(Serialize)]
    struct Request<'a> {
        merge_method: &'a str,
        commit_title: Option<&'a str>,
    }
    #[derive(Deserialize)]
    struct ResponseBody {
        sha: String,
        merged: bool,
        message: String,
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .put(format!(
            "{API_BASE}/repos/{owner}/{repo}/pulls/{number}/merge"
        ))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request {
            merge_method,
            commit_title,
        })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not merge the GitHub pull request.",
            )
            .with_details(error.to_string())
        })?;
    let merged: ResponseBody = response_json(response).await?;
    Ok(MergeResult {
        sha: merged.sha,
        merged: merged.merged,
        message: merged.message,
    })
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubBranch {
    pub name: String,
    pub sha: String,
    pub protected: bool,
}

#[derive(Debug, Deserialize)]
struct BranchWire {
    name: String,
    commit: CommitWire,
    #[serde(default)]
    protected: bool,
}

#[derive(Debug, Deserialize)]
struct CommitWire {
    sha: String,
}

pub async fn list_branches(owner: &str, repo: &str) -> CoreResult<Vec<GitHubBranch>> {
    validate_owner_repo(owner, repo)?;
    let token = authenticated_token().await?;
    let client = http_client()?;
    let rows: Vec<BranchWire> = api_get_pages(
        &client,
        &token,
        format!("{API_BASE}/repos/{owner}/{repo}/branches?per_page=100"),
    )
    .await?;
    Ok(rows
        .into_iter()
        .map(|branch| GitHubBranch {
            name: branch.name,
            sha: branch.commit.sha,
            protected: branch.protected,
        })
        .collect())
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubLabel {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubIssue {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub html_url: String,
    pub body: Option<String>,
    pub user: ActorWire,
    pub labels: Vec<GitHubLabel>,
    pub created_at: String,
}

#[derive(Debug, Deserialize)]
struct IssueWire {
    number: u64,
    title: String,
    state: String,
    html_url: String,
    body: Option<String>,
    user: ActorWire,
    #[serde(default)]
    labels: Vec<LabelWire>,
    #[serde(default)]
    pull_request: Option<Value>,
    created_at: String,
}

#[derive(Debug, Deserialize)]
struct LabelWire {
    name: String,
    color: String,
}

impl From<IssueWire> for GitHubIssue {
    fn from(issue: IssueWire) -> Self {
        Self {
            number: issue.number,
            title: issue.title,
            state: issue.state,
            html_url: issue.html_url,
            body: issue.body,
            user: issue.user,
            labels: issue
                .labels
                .into_iter()
                .map(|label| GitHubLabel {
                    name: label.name,
                    color: label.color,
                })
                .collect(),
            created_at: issue.created_at,
        }
    }
}

pub async fn create_issue(
    owner: &str,
    repo: &str,
    title: &str,
    body: &str,
    labels: &[String],
) -> CoreResult<GitHubIssue> {
    validate_owner_repo(owner, repo)?;
    let title = title.trim();
    if title.is_empty()
        || title.len() > 256
        || title.chars().any(char::is_control)
        || body.len() > 65_536
        || labels.len() > 20
        || labels.iter().any(|label| {
            label.trim().is_empty() || label.len() > 50 || label.chars().any(char::is_control)
        })
    {
        return Err(CoreError::invalid(
            "Enter a valid issue title, description and up to 20 labels.",
        ));
    }
    #[derive(Serialize)]
    struct Request<'a> {
        title: &'a str,
        body: &'a str,
        labels: &'a [String],
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!("{API_BASE}/repos/{owner}/{repo}/issues"))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request {
            title,
            body,
            labels,
        })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(ErrorKind::Network, "Could not create the GitHub issue.")
                .with_details(error.to_string())
        })?;
    let issue: IssueWire = response_json(response).await?;
    Ok(issue.into())
}

pub async fn list_issues(owner: &str, repo: &str) -> CoreResult<Vec<GitHubIssue>> {
    validate_owner_repo(owner, repo)?;
    let token = authenticated_token().await?;
    let client = http_client()?;
    let rows: Vec<IssueWire> = api_get_pages(
        &client,
        &token,
        format!("{API_BASE}/repos/{owner}/{repo}/issues?state=open&sort=created&direction=desc&per_page=100"),
    )
    .await?;
    Ok(rows
        .into_iter()
        .filter(|issue| issue.pull_request.is_none())
        .map(Into::into)
        .collect())
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubWorkflowRun {
    pub id: u64,
    pub name: Option<String>,
    pub display_title: String,
    pub head_branch: String,
    pub event: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub html_url: String,
    pub created_at: String,
    pub updated_at: String,
    pub run_number: u64,
}

#[derive(Debug, Deserialize)]
struct WorkflowRunsWire {
    workflow_runs: Vec<WorkflowRunWire>,
}

#[derive(Debug, Deserialize)]
struct WorkflowRunWire {
    id: u64,
    name: Option<String>,
    #[serde(default)]
    display_title: String,
    head_branch: String,
    event: String,
    status: String,
    conclusion: Option<String>,
    html_url: String,
    created_at: String,
    updated_at: String,
    run_number: u64,
}

pub async fn list_workflow_runs(owner: &str, repo: &str) -> CoreResult<Vec<GitHubWorkflowRun>> {
    validate_owner_repo(owner, repo)?;
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = api_get(
        &client,
        &token,
        &format!("/repos/{owner}/{repo}/actions/runs?per_page=50"),
    )
    .send()
    .await
    .map_err(|error| {
        CoreError::new(ErrorKind::Network, "Could not load GitHub Actions runs.")
            .with_details(error.to_string())
    })?;
    let body: WorkflowRunsWire = response_json(response).await?;
    Ok(body
        .workflow_runs
        .into_iter()
        .map(|run| GitHubWorkflowRun {
            id: run.id,
            name: run.name,
            display_title: run.display_title,
            head_branch: run.head_branch,
            event: run.event,
            status: run.status,
            conclusion: run.conclusion,
            html_url: run.html_url,
            created_at: run.created_at,
            updated_at: run.updated_at,
            run_number: run.run_number,
        })
        .collect())
}

// Pull request review studio data and operations.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubPullRequestFile {
    pub filename: String,
    pub status: String,
    pub additions: u64,
    pub deletions: u64,
    pub changes: u64,
    pub patch: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubReview {
    pub id: u64,
    pub user: ActorWire,
    pub state: String,
    pub body: Option<String>,
    pub submitted_at: Option<String>,
    pub html_url: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubReviewComment {
    pub id: u64,
    pub user: ActorWire,
    pub path: String,
    pub line: Option<u64>,
    pub original_line: Option<u64>,
    #[serde(default)]
    pub in_reply_to_id: Option<u64>,
    pub body: String,
    pub created_at: String,
    pub html_url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubInlineReviewComment {
    pub path: String,
    pub line: u64,
    pub side: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_line: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub start_side: Option<String>,
    pub body: String,
}

pub async fn list_pull_request_files(
    owner: &str,
    repo: &str,
    number: u64,
) -> CoreResult<Vec<GitHubPullRequestFile>> {
    validate_owner_repo(owner, repo)?;
    if number == 0 {
        return Err(CoreError::invalid("Choose a valid pull request."));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    api_get_pages(
        &client,
        &token,
        format!("{API_BASE}/repos/{owner}/{repo}/pulls/{number}/files?per_page=100"),
    )
    .await
}

pub async fn list_pull_request_reviews(
    owner: &str,
    repo: &str,
    number: u64,
) -> CoreResult<Vec<GitHubReview>> {
    validate_owner_repo(owner, repo)?;
    if number == 0 {
        return Err(CoreError::invalid("Choose a valid pull request."));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    api_get_pages(
        &client,
        &token,
        format!("{API_BASE}/repos/{owner}/{repo}/pulls/{number}/reviews?per_page=100"),
    )
    .await
}

pub async fn list_pull_request_review_comments(
    owner: &str,
    repo: &str,
    number: u64,
) -> CoreResult<Vec<GitHubReviewComment>> {
    validate_owner_repo(owner, repo)?;
    if number == 0 {
        return Err(CoreError::invalid("Choose a valid pull request."));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    api_get_pages(
        &client,
        &token,
        format!("{API_BASE}/repos/{owner}/{repo}/pulls/{number}/comments?per_page=100"),
    )
    .await
}

pub async fn reply_to_review_comment(
    owner: &str,
    repo: &str,
    pull_number: u64,
    comment_id: u64,
    body: &str,
) -> CoreResult<GitHubReviewComment> {
    validate_owner_repo(owner, repo)?;
    if pull_number == 0
        || comment_id == 0
        || body.trim().is_empty()
        || body.len() > 16_000
        || body.contains('\0')
    {
        return Err(CoreError::invalid(
            "Enter a valid review reply of up to 16,000 characters.",
        ));
    }
    #[derive(Serialize)]
    struct Request<'a> {
        body: &'a str,
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!(
            "{API_BASE}/repos/{owner}/{repo}/pulls/{pull_number}/comments/{comment_id}/replies"
        ))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request { body: body.trim() })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not reply to the pull request review comment.",
            )
            .with_details(error.to_string())
        })?;
    response_json(response).await
}

pub async fn submit_pull_request_review(
    owner: &str,
    repo: &str,
    number: u64,
    event: &str,
    body: &str,
    comments: &[GitHubInlineReviewComment],
) -> CoreResult<GitHubReview> {
    validate_owner_repo(owner, repo)?;
    if number == 0
        || !matches!(event, "COMMENT" | "APPROVE" | "REQUEST_CHANGES")
        || body.len() > 65_536
        || comments.len() > 50
    {
        return Err(CoreError::invalid("Review details are invalid."));
    }
    if event == "REQUEST_CHANGES" && body.trim().is_empty() {
        return Err(CoreError::invalid("Explain which changes are required."));
    }
    for comment in comments {
        if comment.path.trim().is_empty()
            || comment.path.len() > 1024
            || comment.path.starts_with('/')
            || comment.path.contains("..")
            || comment.path.contains('\0')
            || comment.line == 0
            || !matches!(comment.side.as_str(), "LEFT" | "RIGHT")
            || comment.body.trim().is_empty()
            || comment.body.len() > 16_000
            || comment.start_line.is_some_and(|start_line| {
                start_line == 0
                    || !matches!(comment.start_side.as_deref(), Some("LEFT" | "RIGHT"))
                    || (comment.start_side.as_deref() == Some(comment.side.as_str())
                        && start_line > comment.line)
            })
            || (comment.start_line.is_none() && comment.start_side.is_some())
        {
            return Err(CoreError::invalid(
                "An inline review comment has an invalid path, line or body.",
            ));
        }
    }

    #[derive(Serialize)]
    struct Request<'a> {
        event: &'a str,
        body: &'a str,
        comments: &'a [GitHubInlineReviewComment],
    }

    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!(
            "{API_BASE}/repos/{owner}/{repo}/pulls/{number}/reviews"
        ))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request {
            event,
            body,
            comments,
        })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not submit the pull request review.",
            )
            .with_details(error.to_string())
        })?;
    response_json(response).await
}

pub async fn request_pull_request_reviewers(
    owner: &str,
    repo: &str,
    number: u64,
    reviewers: &[String],
) -> CoreResult<()> {
    validate_owner_repo(owner, repo)?;
    if number == 0
        || reviewers.len() > 15
        || reviewers.iter().any(|name| {
            name.is_empty()
                || name.len() > 39
                || !name
                    .bytes()
                    .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        })
    {
        return Err(CoreError::invalid("Choose valid GitHub reviewers."));
    }

    #[derive(Serialize)]
    struct Request<'a> {
        reviewers: &'a [String],
    }

    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!(
            "{API_BASE}/repos/{owner}/{repo}/pulls/{number}/requested_reviewers"
        ))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request { reviewers })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not request pull request reviewers.",
            )
            .with_details(error.to_string())
        })?;
    response_json::<Value>(response).await.map(|_| ())
}

// GitHub Actions control center.

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubWorkflow {
    pub id: u64,
    pub name: String,
    pub path: String,
    pub state: String,
    pub html_url: String,
}

#[derive(Debug, Deserialize)]
struct WorkflowListWire {
    workflows: Vec<GitHubWorkflow>,
}

pub async fn list_workflows(owner: &str, repo: &str) -> CoreResult<Vec<GitHubWorkflow>> {
    validate_owner_repo(owner, repo)?;
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = api_get(
        &client,
        &token,
        &format!("/repos/{owner}/{repo}/actions/workflows?per_page=100"),
    )
    .send()
    .await
    .map_err(|error| {
        CoreError::new(
            ErrorKind::Network,
            "Could not load GitHub Actions workflows.",
        )
        .with_details(error.to_string())
    })?;
    let body: WorkflowListWire = response_json(response).await?;
    Ok(body.workflows)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubWorkflowStep {
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub number: u64,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubWorkflowJob {
    pub id: u64,
    pub name: String,
    pub status: String,
    pub conclusion: Option<String>,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
    pub html_url: String,
    #[serde(default)]
    pub steps: Vec<GitHubWorkflowStep>,
}

#[derive(Debug, Deserialize)]
struct WorkflowJobsWire {
    jobs: Vec<GitHubWorkflowJob>,
}

pub async fn list_workflow_jobs(
    owner: &str,
    repo: &str,
    run_id: u64,
) -> CoreResult<Vec<GitHubWorkflowJob>> {
    validate_owner_repo(owner, repo)?;
    if run_id == 0 {
        return Err(CoreError::invalid("Choose a valid workflow run."));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = api_get(
        &client,
        &token,
        &format!("/repos/{owner}/{repo}/actions/runs/{run_id}/jobs?per_page=100"),
    )
    .send()
    .await
    .map_err(|error| {
        CoreError::new(ErrorKind::Network, "Could not load workflow jobs.")
            .with_details(error.to_string())
    })?;
    let body: WorkflowJobsWire = response_json(response).await?;
    Ok(body.jobs)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubWorkflowArtifact {
    pub id: u64,
    pub name: String,
    pub size_in_bytes: u64,
    pub expired: bool,
    pub created_at: Option<String>,
    pub expires_at: Option<String>,
}

#[derive(Debug, Deserialize)]
struct WorkflowArtifactsWire {
    artifacts: Vec<GitHubWorkflowArtifact>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GitHubWorkflowJobLog {
    pub content: String,
    pub truncated: bool,
}

struct TempLogArchive(PathBuf);

impl Drop for TempLogArchive {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

pub async fn list_workflow_artifacts(
    owner: &str,
    repo: &str,
    run_id: u64,
) -> CoreResult<Vec<GitHubWorkflowArtifact>> {
    validate_owner_repo(owner, repo)?;
    if run_id == 0 {
        return Err(CoreError::invalid("Choose a valid workflow run."));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = api_get(
        &client,
        &token,
        &format!("/repos/{owner}/{repo}/actions/runs/{run_id}/artifacts?per_page=100"),
    )
    .send()
    .await
    .map_err(|error| {
        CoreError::new(ErrorKind::Network, "Could not load workflow artifacts.")
            .with_details(error.to_string())
    })?;
    let body: WorkflowArtifactsWire = response_json(response).await?;
    Ok(body.artifacts)
}

struct TempArtifactFile(PathBuf);

impl Drop for TempArtifactFile {
    fn drop(&mut self) {
        let _ = std::fs::remove_file(&self.0);
    }
}

pub async fn download_workflow_artifact(
    owner: &str,
    repo: &str,
    artifact_id: u64,
    destination_path: &str,
) -> CoreResult<String> {
    const MAX_ARTIFACT_BYTES: u64 = 250 * 1024 * 1024;
    validate_owner_repo(owner, repo)?;
    if artifact_id == 0 || destination_path.trim().is_empty() || destination_path.len() > 4096 {
        return Err(CoreError::invalid(
            "Choose a valid artifact and save destination.",
        ));
    }
    let destination = PathBuf::from(destination_path);
    if destination
        .extension()
        .and_then(|value| value.to_str())
        .is_none_or(|value| !value.eq_ignore_ascii_case("zip"))
    {
        return Err(CoreError::invalid(
            "Save GitHub Actions artifacts as a .zip archive.",
        ));
    }
    let parent = destination
        .parent()
        .filter(|path| !path.as_os_str().is_empty())
        .ok_or_else(|| CoreError::invalid("Choose a valid artifact destination folder."))?;
    let parent = std::fs::canonicalize(parent).map_err(|error| {
        CoreError::new(
            ErrorKind::NotFound,
            "The artifact destination folder no longer exists.",
        )
        .with_details(error.to_string())
    })?;
    let file_name = destination
        .file_name()
        .ok_or_else(|| CoreError::invalid("Choose a file name for the artifact."))?;
    let final_path = parent.join(file_name);

    let token = authenticated_token().await?;
    let client = http_client()?;
    let mut response = api_get(
        &client,
        &token,
        &format!("/repos/{owner}/{repo}/actions/artifacts/{artifact_id}/zip"),
    )
    .send()
    .await
    .map_err(|error| {
        CoreError::new(
            ErrorKind::Network,
            "Could not download the GitHub Actions artifact.",
        )
        .with_details(error.to_string())
    })?;
    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        let message = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|value| {
                value
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_else(|| "GitHub rejected the artifact download.".to_string());
        return Err(api_error(status, &message));
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_ARTIFACT_BYTES)
    {
        return Err(CoreError::invalid(
            "This artifact exceeds Rama's 250 MiB download safety limit.",
        ));
    }

    let temp_path = parent.join(format!(".rama-artifact-{}.part", uuid::Uuid::new_v4()));
    let _temp_guard = TempArtifactFile(temp_path.clone());
    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&temp_path)
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "Could not create the temporary artifact file.",
            )
            .with_details(error.to_string())
        })?;
    let mut downloaded = 0_u64;
    while let Some(chunk) = response.chunk().await.map_err(|error| {
        CoreError::new(ErrorKind::Network, "The artifact download was interrupted.")
            .with_details(error.to_string())
    })? {
        downloaded = downloaded.saturating_add(chunk.len() as u64);
        if downloaded > MAX_ARTIFACT_BYTES {
            return Err(CoreError::invalid(
                "This artifact exceeds Rama's 250 MiB download safety limit.",
            ));
        }
        file.write_all(&chunk).await.map_err(|error| {
            CoreError::new(ErrorKind::Io, "Could not write the downloaded artifact.")
                .with_details(error.to_string())
        })?;
    }
    file.flush().await.map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not finish writing the artifact.")
            .with_details(error.to_string())
    })?;
    file.sync_all().await.map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not sync the downloaded artifact.")
            .with_details(error.to_string())
    })?;
    drop(file);
    tokio::fs::rename(&temp_path, &final_path)
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "Could not move the artifact into the selected location.",
            )
            .with_details(error.to_string())
        })?;
    Ok(final_path.to_string_lossy().into_owned())
}

pub async fn workflow_job_logs(
    owner: &str,
    repo: &str,
    job_id: u64,
) -> CoreResult<GitHubWorkflowJobLog> {
    const MAX_ARCHIVE_BYTES: usize = 20 * 1024 * 1024;
    const MAX_LOG_BYTES: usize = 1024 * 1024;

    validate_owner_repo(owner, repo)?;
    if job_id == 0 {
        return Err(CoreError::invalid("Choose a valid workflow job."));
    }

    let token = authenticated_token().await?;
    let client = http_client()?;
    let mut response = api_get(
        &client,
        &token,
        &format!("/repos/{owner}/{repo}/actions/jobs/{job_id}/logs"),
    )
    .send()
    .await
    .map_err(|error| {
        CoreError::new(ErrorKind::Network, "Could not download workflow job logs.")
            .with_details(error.to_string())
    })?;

    if !response.status().is_success() {
        let status = response.status();
        let body = response.text().await.unwrap_or_default();
        let message = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|value| {
                value
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_else(|| "GitHub rejected the workflow log request.".to_string());
        return Err(api_error(status, &message));
    }

    // GitHub serves job logs as a ZIP archive. Bound the compressed download,
    // then stream at most 1 MiB of extracted text to protect memory use.
    let mut archive = Vec::with_capacity(256 * 1024);
    while let Some(chunk) = response.chunk().await.map_err(|error| {
        CoreError::new(ErrorKind::Network, "Could not read workflow job logs.")
            .with_details(error.to_string())
    })? {
        if archive.len().saturating_add(chunk.len()) > MAX_ARCHIVE_BYTES {
            return Err(CoreError::invalid(
                "This job log archive is too large to preview in Rama. Open the run on GitHub to inspect the complete logs.",
            ));
        }
        archive.extend_from_slice(&chunk);
    }

    let archive_path =
        std::env::temp_dir().join(format!("rama-actions-logs-{}.zip", uuid::Uuid::new_v4()));
    let _archive_guard = TempLogArchive(archive_path.clone());
    let mut archive_file = OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&archive_path)
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "Could not prepare the temporary workflow log archive.",
            )
            .with_details(error.to_string())
        })?;
    archive_file.write_all(&archive).map_err(|error| {
        CoreError::new(
            ErrorKind::Io,
            "Could not save the temporary workflow log archive.",
        )
        .with_details(error.to_string())
    })?;
    drop(archive_file);

    let mut child = Command::new("unzip")
        .arg("-p")
        .arg(&archive_path)
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .kill_on_drop(true)
        .spawn()
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Io,
                "Rama could not start the ZIP reader needed to preview workflow logs.",
            )
            .with_details(error.to_string())
        })?;

    let stdout = child.stdout.take().ok_or_else(|| {
        CoreError::new(
            ErrorKind::Io,
            "Rama could not read the extracted workflow logs.",
        )
    })?;
    let mut extracted = Vec::with_capacity(64 * 1024);
    stdout
        .take((MAX_LOG_BYTES + 1) as u64)
        .read_to_end(&mut extracted)
        .await
        .map_err(|error| {
            CoreError::new(ErrorKind::Io, "Could not extract workflow job logs.")
                .with_details(error.to_string())
        })?;

    let truncated = extracted.len() > MAX_LOG_BYTES;
    if truncated {
        extracted.truncate(MAX_LOG_BYTES);
        let _ = child.kill().await;
    }
    let status = child.wait().await.map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not finish reading workflow job logs.")
            .with_details(error.to_string())
    })?;
    if !status.success() && !truncated {
        return Err(CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub's workflow log archive could not be unpacked.",
        ));
    }

    let raw = String::from_utf8_lossy(&extracted);
    let content = rama_core::redact::redact(&raw);
    Ok(GitHubWorkflowJobLog { content, truncated })
}
#[derive(Debug, Clone, Serialize)]
pub struct GitHubReviewThreadComment {
    pub id: String,
    pub database_id: Option<u64>,
    pub body: String,
    pub created_at: Option<String>,
    pub url: Option<String>,
    pub author_login: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubReviewThread {
    pub id: String,
    pub is_resolved: bool,
    pub is_outdated: bool,
    pub path: String,
    pub line: Option<u64>,
    pub start_line: Option<u64>,
    pub comments: Vec<GitHubReviewThreadComment>,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitHubReviewThreadResolution {
    pub thread_id: String,
    pub is_resolved: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphQLPageInfo {
    has_next_page: bool,
    end_cursor: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GraphQLAuthor {
    login: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphQLReviewCommentWire {
    id: String,
    database_id: Option<u64>,
    body: String,
    created_at: Option<String>,
    url: Option<String>,
    author: Option<GraphQLAuthor>,
}

#[derive(Debug, Deserialize)]
struct GraphQLReviewComments {
    nodes: Vec<GraphQLReviewCommentWire>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct GraphQLReviewThreadWire {
    id: String,
    is_resolved: bool,
    #[serde(default)]
    is_outdated: bool,
    path: String,
    line: Option<u64>,
    start_line: Option<u64>,
    comments: GraphQLReviewComments,
}

#[derive(Debug, Deserialize)]
struct GraphQLReviewThreadConnection {
    nodes: Vec<GraphQLReviewThreadWire>,
    #[serde(rename = "pageInfo")]
    page_info: GraphQLPageInfo,
}

async fn github_graphql_data(token: &str, query: &str, variables: Value) -> CoreResult<Value> {
    let client = http_client()?;
    let response = client
        .post("https://api.github.com/graphql")
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&json!({ "query": query, "variables": variables }))
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not contact GitHub's GraphQL API.",
            )
            .with_details(error.to_string())
        })?;
    let status = response.status();
    let body = response.text().await.unwrap_or_default();
    if !status.is_success() {
        let message = serde_json::from_str::<Value>(&body)
            .ok()
            .and_then(|value| {
                value
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_string)
            })
            .unwrap_or_else(|| "GitHub rejected the GraphQL request.".to_string());
        return Err(api_error(status, &message));
    }
    let value: Value = serde_json::from_str(&body).map_err(|error| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned unreadable GraphQL data.",
        )
        .with_details(error.to_string())
    })?;
    if let Some(errors) = value
        .get("errors")
        .and_then(Value::as_array)
        .filter(|rows| !rows.is_empty())
    {
        let messages = errors
            .iter()
            .filter_map(|error| error.get("message").and_then(Value::as_str))
            .take(5)
            .collect::<Vec<_>>()
            .join("; ");
        return Err(CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub could not complete the review-thread operation.",
        )
        .with_details(messages));
    }
    value
        .get("data")
        .cloned()
        .ok_or_else(|| CoreError::new(ErrorKind::GitHubApi, "GitHub returned no GraphQL data."))
}

pub async fn list_pull_request_review_threads(
    owner: &str,
    repo: &str,
    pr_number: u64,
) -> CoreResult<Vec<GitHubReviewThread>> {
    validate_owner_repo(owner, repo)?;
    if pr_number == 0 {
        return Err(CoreError::invalid("Choose a valid pull request."));
    }
    const QUERY: &str = r#"
        query($owner: String!, $repo: String!, $number: Int!, $cursor: String) {
          repository(owner: $owner, name: $repo) {
            pullRequest(number: $number) {
              reviewThreads(first: 100, after: $cursor) {
                nodes {
                  id isResolved isOutdated path line startLine
                  comments(first: 50) {
                    nodes { id databaseId body createdAt url author { login } }
                  }
                }
                pageInfo { hasNextPage endCursor }
              }
            }
          }
        }
    "#;
    let token = authenticated_token().await?;
    let mut cursor: Option<String> = None;
    let mut rows = Vec::new();
    for page in 0..20 {
        let variables = json!({
            "owner": owner,
            "repo": repo,
            "number": pr_number,
            "cursor": cursor
        });
        let data = github_graphql_data(&token, QUERY, variables).await?;
        let connection_value = data
            .pointer("/repository/pullRequest/reviewThreads")
            .cloned()
            .ok_or_else(|| {
                CoreError::new(
                    ErrorKind::NotFound,
                    "The pull request or its review-thread data could not be found.",
                )
            })?;
        let connection: GraphQLReviewThreadConnection = serde_json::from_value(connection_value)
            .map_err(|error| {
                CoreError::new(
                    ErrorKind::GitHubApi,
                    "GitHub returned invalid review-thread data.",
                )
                .with_details(error.to_string())
            })?;
        rows.extend(connection.nodes.into_iter().map(|thread| {
            GitHubReviewThread {
                id: thread.id,
                is_resolved: thread.is_resolved,
                is_outdated: thread.is_outdated,
                path: thread.path,
                line: thread.line,
                start_line: thread.start_line,
                comments: thread
                    .comments
                    .nodes
                    .into_iter()
                    .map(|comment| GitHubReviewThreadComment {
                        id: comment.id,
                        database_id: comment.database_id,
                        body: comment.body,
                        created_at: comment.created_at,
                        url: comment.url,
                        author_login: comment.author.map(|author| author.login),
                    })
                    .collect(),
            }
        }));
        if !connection.page_info.has_next_page {
            return Ok(rows);
        }
        cursor = connection.page_info.end_cursor;
        if cursor.is_none() || page == 19 {
            return Err(CoreError::new(
                ErrorKind::InvalidInput,
                "This pull request has more review threads than Rama will load in one request.",
            )
            .with_actions(["Open the pull request on GitHub to inspect the full discussion"]));
        }
    }
    Ok(rows)
}

pub async fn set_pull_request_review_thread_resolved(
    thread_id: &str,
    resolved: bool,
) -> CoreResult<GitHubReviewThreadResolution> {
    if thread_id.trim().is_empty()
        || thread_id.len() > 300
        || thread_id.chars().any(char::is_control)
    {
        return Err(CoreError::invalid("Choose a valid GitHub review thread."));
    }
    let query = if resolved {
        r#"mutation($threadId: ID!) {
            resolveReviewThread(input: { threadId: $threadId }) {
                thread { id isResolved }
            }
        }"#
    } else {
        r#"mutation($threadId: ID!) {
            unresolveReviewThread(input: { threadId: $threadId }) {
                thread { id isResolved }
            }
        }"#
    };
    let token = authenticated_token().await?;
    let data = github_graphql_data(&token, query, json!({ "threadId": thread_id })).await?;
    let path = if resolved {
        "/resolveReviewThread/thread"
    } else {
        "/unresolveReviewThread/thread"
    };
    let thread = data.pointer(path).ok_or_else(|| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub did not return the updated review thread.",
        )
    })?;
    let is_resolved = thread
        .get("isResolved")
        .and_then(Value::as_bool)
        .ok_or_else(|| {
            CoreError::new(
                ErrorKind::GitHubApi,
                "GitHub returned an invalid review-thread state.",
            )
        })?;
    Ok(GitHubReviewThreadResolution {
        thread_id: thread_id.to_string(),
        is_resolved,
    })
}

async fn actions_empty_response(response: Response, message: &str) -> CoreResult<()> {
    let status = response.status();
    if status.is_success() {
        return Ok(());
    }
    let body = response.text().await.unwrap_or_default();
    let detail = serde_json::from_str::<Value>(&body)
        .ok()
        .and_then(|value| {
            value
                .get("message")
                .and_then(Value::as_str)
                .map(str::to_string)
        })
        .unwrap_or_else(|| message.to_string());
    Err(api_error(status, &detail))
}

pub async fn rerun_workflow(
    owner: &str,
    repo: &str,
    run_id: u64,
    failed_only: bool,
) -> CoreResult<()> {
    validate_owner_repo(owner, repo)?;
    if run_id == 0 {
        return Err(CoreError::invalid("Choose a valid workflow run."));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let suffix = if failed_only {
        "rerun-failed-jobs"
    } else {
        "rerun"
    };
    let response = client
        .post(format!(
            "{API_BASE}/repos/{owner}/{repo}/actions/runs/{run_id}/{suffix}"
        ))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not rerun the GitHub Actions workflow.",
            )
            .with_details(error.to_string())
        })?;
    actions_empty_response(response, "GitHub rejected the rerun request.").await
}

pub async fn cancel_workflow(owner: &str, repo: &str, run_id: u64) -> CoreResult<()> {
    validate_owner_repo(owner, repo)?;
    if run_id == 0 {
        return Err(CoreError::invalid("Choose a valid workflow run."));
    }
    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!(
            "{API_BASE}/repos/{owner}/{repo}/actions/runs/{run_id}/cancel"
        ))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not cancel the GitHub Actions run.",
            )
            .with_details(error.to_string())
        })?;
    actions_empty_response(response, "GitHub rejected the cancellation request.").await
}

pub async fn dispatch_workflow(
    owner: &str,
    repo: &str,
    workflow_id: &str,
    branch: &str,
    inputs: Value,
) -> CoreResult<()> {
    validate_owner_repo(owner, repo)?;
    if workflow_id.is_empty()
        || workflow_id.len() > 128
        || !workflow_id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'_' | b'-'))
        || branch.trim().is_empty()
        || branch.len() > 255
        || branch.starts_with('-')
        || branch.chars().any(char::is_control)
        || !inputs.is_object()
        || inputs.as_object().is_some_and(|map| map.len() > 20)
    {
        return Err(CoreError::invalid("Workflow dispatch details are invalid."));
    }

    #[derive(Serialize)]
    struct Request<'a> {
        #[serde(rename = "ref")]
        branch: &'a str,
        inputs: Value,
    }

    let token = authenticated_token().await?;
    let client = http_client()?;
    let response = client
        .post(format!(
            "{API_BASE}/repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches"
        ))
        .bearer_auth(token)
        .header(ACCEPT, "application/vnd.github+json")
        .header("X-GitHub-Api-Version", API_VERSION)
        .json(&Request { branch, inputs })
        .send()
        .await
        .map_err(|error| {
            CoreError::new(
                ErrorKind::Network,
                "Could not dispatch the GitHub Actions workflow.",
            )
            .with_details(error.to_string())
        })?;
    actions_empty_response(response, "GitHub rejected the workflow dispatch.").await
}
