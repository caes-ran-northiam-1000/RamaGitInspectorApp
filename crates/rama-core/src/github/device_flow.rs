//! OAuth device flow for a GitHub App.
//!
//! 1. `start` asks GitHub for a device code and a short user code.
//! 2. The user opens `verification_uri` and enters the user code.
//! 3. `poll` is called at the returned interval until it yields a token,
//!    the code expires, or the user denies access. `slow_down` raises the interval.
//!
//! No client secret is embedded: the device flow needs only the public client id.

use super::models::{DeviceCode, DevicePoll, OAuthTokenResponse};
use crate::error::{CoreError, CoreResult, ErrorKind};
use std::time::Duration;

const DEVICE_CODE_URL: &str = "https://github.com/login/device/code";
const TOKEN_URL: &str = "https://github.com/login/oauth/access_token";
const GRANT_TYPE: &str = "urn:ietf:params:oauth:grant-type:device_code";

fn http() -> CoreResult<reqwest::Client> {
    reqwest::Client::builder()
        .user_agent("rama-git-inspector")
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| {
            CoreError::new(ErrorKind::Network, "Could not start the network client.")
                .with_details(e.to_string())
        })
}

pub async fn start(client_id: &str) -> CoreResult<DeviceCode> {
    let resp = http()?
        .post(DEVICE_CODE_URL)
        .header("Accept", "application/json")
        .form(&[("client_id", client_id)])
        .send()
        .await
        .map_err(|_| {
            CoreError::new(
                ErrorKind::Network,
                "Could not reach GitHub to start sign-in.",
            )
        })?;
    let status = resp.status();
    let text = resp.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(CoreError::new(
            ErrorKind::Authentication,
            "GitHub refused to start sign-in.",
        )
        .with_details(format!("HTTP {}", status.as_u16()))
        .with_actions(["Check that the GitHub App client ID is configured"]));
    }
    serde_json::from_str(&text).map_err(|e| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned an unexpected sign-in response.",
        )
        .with_details(e.to_string())
    })
}

pub async fn poll(client_id: &str, device_code: &str) -> CoreResult<DevicePoll> {
    let resp = http()?
        .post(TOKEN_URL)
        .header("Accept", "application/json")
        .form(&[
            ("client_id", client_id),
            ("device_code", device_code),
            ("grant_type", GRANT_TYPE),
        ])
        .send()
        .await
        .map_err(|_| {
            CoreError::new(
                ErrorKind::Network,
                "Could not reach GitHub while waiting for approval.",
            )
        })?;
    let body: OAuthTokenResponse = resp.json().await.map_err(|e| {
        CoreError::new(
            ErrorKind::GitHubApi,
            "GitHub returned an unexpected sign-in response.",
        )
        .with_details(e.to_string())
    })?;
    Ok(interpret(body))
}

pub(crate) fn interpret(body: OAuthTokenResponse) -> DevicePoll {
    if let Some(token) = body.access_token.filter(|t| !t.is_empty()) {
        return DevicePoll::Token(token);
    }
    match body.error.as_deref() {
        Some("authorization_pending") => DevicePoll::Pending,
        Some("slow_down") => DevicePoll::SlowDown {
            interval: body.interval.unwrap_or(10),
        },
        Some("expired_token") => DevicePoll::Expired,
        Some("access_denied") => DevicePoll::Denied,
        _ => DevicePoll::Expired,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body(token: Option<&str>, error: Option<&str>) -> OAuthTokenResponse {
        OAuthTokenResponse {
            access_token: token.map(String::from),
            error: error.map(String::from),
            interval: Some(15),
        }
    }

    #[test]
    fn interprets_device_flow_states() {
        assert_eq!(
            interpret(body(None, Some("authorization_pending"))),
            DevicePoll::Pending
        );
        assert_eq!(
            interpret(body(None, Some("slow_down"))),
            DevicePoll::SlowDown { interval: 15 }
        );
        assert_eq!(
            interpret(body(None, Some("access_denied"))),
            DevicePoll::Denied
        );
        assert_eq!(
            interpret(body(None, Some("expired_token"))),
            DevicePoll::Expired
        );
        assert_eq!(
            interpret(body(Some("gho_x"), None)),
            DevicePoll::Token("gho_x".into())
        );
    }
}
