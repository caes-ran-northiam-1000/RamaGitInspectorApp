//! Minimal REST client for api.github.com with typed error mapping.
//!
//! Requests use `Authorization: Bearer <token>`. The token is held in memory
//! only for the life of the client and never logged.

use super::models::ApiErrorBody;
use crate::error::{CoreError, CoreResult, ErrorKind};
use reqwest::{Method, StatusCode};
use serde::{de::DeserializeOwned, Serialize};
use std::time::Duration;

pub const API_BASE: &str = "https://api.github.com";
const USER_AGENT: &str = "rama-git-inspector";

#[derive(Clone)]
pub struct GitHubClient {
    http: reqwest::Client,
    base: String,
    token: String,
}

impl std::fmt::Debug for GitHubClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("GitHubClient")
            .field("base", &self.base)
            .field("token", &"<redacted>")
            .finish()
    }
}

impl GitHubClient {
    pub fn new(token: impl Into<String>) -> CoreResult<Self> {
        Self::with_base(API_BASE, token)
    }

    pub fn with_base(base: &str, token: impl Into<String>) -> CoreResult<Self> {
        let http = reqwest::Client::builder()
            .user_agent(USER_AGENT)
            .timeout(Duration::from_secs(30))
            .build()
            .map_err(|e| {
                CoreError::new(ErrorKind::Network, "Could not start the network client.")
                    .with_details(e.to_string())
            })?;
        Ok(Self {
            http,
            base: base.trim_end_matches('/').to_string(),
            token: token.into(),
        })
    }

    pub async fn get<T: DeserializeOwned>(&self, path: &str) -> CoreResult<T> {
        self.request::<(), T>(Method::GET, path, None).await
    }

    pub async fn post<B: Serialize, T: DeserializeOwned>(
        &self,
        path: &str,
        body: &B,
    ) -> CoreResult<T> {
        self.request(Method::POST, path, Some(body)).await
    }

    async fn request<B: Serialize, T: DeserializeOwned>(
        &self,
        method: Method,
        path: &str,
        body: Option<&B>,
    ) -> CoreResult<T> {
        let url = format!("{}{}", self.base, path);
        let mut req = self
            .http
            .request(method, &url)
            .header("Accept", "application/vnd.github+json")
            .header("X-GitHub-Api-Version", "2022-11-28")
            .bearer_auth(&self.token);
        if let Some(b) = body {
            req = req.json(b);
        }
        let resp = req.send().await.map_err(network_error)?;
        let status = resp.status();
        let text = resp.text().await.map_err(network_error)?;
        if status.is_success() {
            serde_json::from_str(&text).map_err(|e| {
                CoreError::new(
                    ErrorKind::GitHubApi,
                    "GitHub returned a response the app did not understand.",
                )
                .with_details(e.to_string())
            })
        } else {
            Err(map_api_error(status, &text))
        }
    }
}

fn network_error(e: reqwest::Error) -> CoreError {
    let message = if e.is_timeout() {
        "GitHub did not respond in time."
    } else {
        "Could not reach GitHub. Check your internet connection."
    };
    CoreError::new(ErrorKind::Network, message).with_actions(["Check your connection and retry"])
}

/// Maps a GitHub error status and body to a plain-language error.
pub fn map_api_error(status: StatusCode, body: &str) -> CoreError {
    let parsed: Option<ApiErrorBody> = serde_json::from_str(body).ok();
    let api_message = parsed.as_ref().and_then(|b| {
        b.errors
            .iter()
            .filter_map(|e| e.message.clone())
            .next()
            .or_else(|| b.message.clone())
    });
    let lower = body.to_lowercase();

    match status.as_u16() {
        401 => CoreError::new(
            ErrorKind::Authentication,
            "Your GitHub sign-in has expired or was revoked.",
        )
        .with_actions(["Sign in to GitHub again"]),
        403 | 429 if lower.contains("rate limit") || status.as_u16() == 429 => CoreError::new(
            ErrorKind::RateLimited,
            "GitHub is rate limiting requests right now.",
        )
        .with_actions(["Wait a few minutes, then retry"]),
        403 => CoreError::new(
            ErrorKind::Permission,
            "GitHub denied this action for your account.",
        )
        .with_actions([
            "Check the permissions granted to the app",
            "Ask an organization owner for access",
        ]),
        404 => CoreError::new(
            ErrorKind::NotFound,
            "GitHub could not find that account or repository.",
        )
        .with_actions(["Check the owner and repository name"]),
        422 => CoreError::invalid(
            api_message.unwrap_or_else(|| "GitHub rejected these details.".into()),
        )
        .with_actions(["Check the name and try again"]),
        s if s >= 500 => CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub is having problems. Try again later.",
        )
        .with_details(format!("HTTP {s}")),
        s => CoreError::new(
            ErrorKind::GitHubApi,
            format!("GitHub returned an unexpected status ({s})."),
        )
        .with_details(api_message.unwrap_or_default()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_common_statuses() {
        assert_eq!(
            map_api_error(StatusCode::UNAUTHORIZED, "{}").kind,
            ErrorKind::Authentication
        );
        assert_eq!(
            map_api_error(StatusCode::FORBIDDEN, "API rate limit exceeded").kind,
            ErrorKind::RateLimited
        );
        assert_eq!(
            map_api_error(StatusCode::FORBIDDEN, "Resource not accessible").kind,
            ErrorKind::Permission
        );
        assert_eq!(
            map_api_error(StatusCode::NOT_FOUND, "{}").kind,
            ErrorKind::NotFound
        );
    }

    #[test]
    fn validation_errors_surface_github_message() {
        let body = r#"{"message":"Validation Failed","errors":[{"message":"name already exists on this account"}]}"#;
        let err = map_api_error(StatusCode::UNPROCESSABLE_ENTITY, body);
        assert_eq!(err.kind, ErrorKind::InvalidInput);
        assert_eq!(err.message, "name already exists on this account");
    }

    #[test]
    fn debug_output_hides_token() {
        let client = GitHubClient::with_base("https://example.invalid", "ghp_secret").unwrap();
        assert!(!format!("{client:?}").contains("ghp_secret"));
    }
}
