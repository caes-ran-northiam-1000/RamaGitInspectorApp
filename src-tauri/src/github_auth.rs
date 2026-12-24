//! Secure GitHub OAuth token storage and Git askpass integration.
//!
//! Access and refresh tokens are stored only in the macOS Keychain. Git receives
//! the current app executable as GIT_ASKPASS; the helper retrieves the token
//! directly from Keychain when Git requests an HTTPS credential. No token is
//! placed in a URL, command argument, Git config entry, or operation journal.

use rama_core::{CoreError, CoreResult, ErrorKind};

const KEYCHAIN_SERVICE: &str = "com.rama.git-inspector";
const ACCESS_TOKEN_ACCOUNT: &str = "github_oauth_token";
const REFRESH_TOKEN_ACCOUNT: &str = "github_oauth_refresh_token";

#[cfg(target_os = "macos")]
fn keychain_entry(account: &str) -> CoreResult<keyring::Entry> {
    keyring::Entry::new(KEYCHAIN_SERVICE, account).map_err(|error| {
        CoreError::new(ErrorKind::Io, "Could not access the macOS Keychain.")
            .with_details(error.to_string())
    })
}

pub fn store_tokens(access_token: &str, refresh_token: Option<&str>) -> CoreResult<()> {
    if access_token.trim().is_empty() || access_token.len() > 16_384 {
        return Err(CoreError::invalid(
            "GitHub returned an invalid access token.",
        ));
    }
    #[cfg(target_os = "macos")]
    {
        keychain_entry(ACCESS_TOKEN_ACCOUNT)?
            .set_password(access_token)
            .map_err(|error| {
                CoreError::new(
                    ErrorKind::Io,
                    "Could not save the GitHub access token to macOS Keychain.",
                )
                .with_details(error.to_string())
            })?;
        if let Some(refresh_token) = refresh_token.filter(|token| !token.trim().is_empty()) {
            keychain_entry(REFRESH_TOKEN_ACCOUNT)?
                .set_password(refresh_token)
                .map_err(|error| {
                    CoreError::new(
                        ErrorKind::Io,
                        "Could not save the GitHub refresh token to macOS Keychain.",
                    )
                    .with_details(error.to_string())
                })?;
        } else {
            // A newly issued access token without a refresh token must not be
            // paired with a refresh token left by an older account session.
            match keychain_entry(REFRESH_TOKEN_ACCOUNT)?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => {}
                Err(error) => {
                    return Err(CoreError::new(
                        ErrorKind::Io,
                        "Could not clear an older GitHub refresh token from macOS Keychain.",
                    )
                    .with_details(error.to_string()));
                }
            }
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = refresh_token;
        Err(CoreError::not_allowed(
            "GitHub OAuth token storage is currently supported by the macOS app build.",
        ))
    }
}

pub fn access_token() -> CoreResult<Option<String>> {
    #[cfg(target_os = "macos")]
    {
        match keychain_entry(ACCESS_TOKEN_ACCOUNT)?.get_password() {
            Ok(token) if !token.is_empty() => Ok(Some(token)),
            Ok(_) => Ok(None),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(CoreError::new(
                ErrorKind::Io,
                "Could not read the GitHub access token from macOS Keychain.",
            )
            .with_details(error.to_string())),
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(None)
    }
}

pub fn refresh_token() -> CoreResult<Option<String>> {
    #[cfg(target_os = "macos")]
    {
        match keychain_entry(REFRESH_TOKEN_ACCOUNT)?.get_password() {
            Ok(token) if !token.is_empty() => Ok(Some(token)),
            Ok(_) => Ok(None),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(error) => Err(CoreError::new(
                ErrorKind::Io,
                "Could not read the GitHub refresh token from macOS Keychain.",
            )
            .with_details(error.to_string())),
        }
    }
    #[cfg(not(target_os = "macos"))]
    {
        Ok(None)
    }
}

pub fn logout() -> CoreResult<()> {
    #[cfg(target_os = "macos")]
    {
        for account in [ACCESS_TOKEN_ACCOUNT, REFRESH_TOKEN_ACCOUNT] {
            match keychain_entry(account)?.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => {}
                Err(error) => {
                    return Err(CoreError::new(
                        ErrorKind::Io,
                        "Could not remove GitHub credentials from macOS Keychain.",
                    )
                    .with_details(error.to_string()));
                }
            }
        }
        Ok(())
    }
    #[cfg(not(target_os = "macos"))]
    {
        Err(CoreError::not_allowed(
            "GitHub OAuth token storage is currently supported by the macOS app build.",
        ))
    }
}

/// Only HTTPS github.com remotes use the OAuth askpass helper. SSH remotes keep
/// using the user's normal ssh-agent identity.
pub fn is_github_https_remote(url: &str) -> bool {
    let Ok(parsed) = reqwest::Url::parse(url.trim()) else {
        return false;
    };
    parsed.scheme() == "https"
        && parsed
            .host_str()
            .is_some_and(|host| host.eq_ignore_ascii_case("github.com"))
        && parsed.port_or_known_default() == Some(443)
        && parsed.username().is_empty()
        && parsed.password().is_none()
}

pub fn git_askpass_env_for_url(url: &str) -> CoreResult<Vec<(String, String)>> {
    if !is_github_https_remote(url) || access_token()?.is_none() {
        return Ok(Vec::new());
    }
    let executable = std::env::current_exe().map_err(|error| {
        CoreError::new(
            ErrorKind::Io,
            "Could not locate the Rama executable for Git credential access.",
        )
        .with_details(error.to_string())
    })?;
    let executable = executable.to_string_lossy().into_owned();
    Ok(vec![
        ("GIT_ASKPASS".into(), executable),
        ("GIT_ASKPASS_REQUIRE".into(), "force".into()),
        ("RAMA_GITHUB_ASKPASS".into(), "1".into()),
        ("GIT_TERMINAL_PROMPT".into(), "0".into()),
    ])
}

fn askpass_prompt_is_github(prompt: &str) -> bool {
    let lower = prompt.to_ascii_lowercase();
    let Some(start) = lower.find("https://").map(|index| index + "https://".len()) else {
        return false;
    };
    let authority = lower[start..]
        .split(|character| matches!(character, '/' | '\'' | '"' | ' ' | '\\'))
        .next()
        .unwrap_or("");
    let host_and_port = authority.rsplit('@').next().unwrap_or("");
    host_and_port == "github.com" || host_and_port == "github.com:443"
}

/// Called only by the short-lived child process launched by Git as GIT_ASKPASS.
/// Git may invoke askpass for multiple hosts during "fetch --all"; never return
/// the GitHub token unless the parsed prompt authority is exactly github.com.
pub fn askpass_response(prompt: &str) -> CoreResult<String> {
    if !askpass_prompt_is_github(prompt) {
        return Err(CoreError::new(
            ErrorKind::NotAllowed,
            "The GitHub askpass helper only serves github.com credentials.",
        ));
    }
    if prompt.to_ascii_lowercase().contains("username") {
        return Ok("x-access-token".to_string());
    }
    access_token()?.ok_or_else(|| {
        CoreError::new(
            ErrorKind::Authentication,
            "No GitHub OAuth token is available in macOS Keychain.",
        )
        .with_actions(["Connect a GitHub account in the GitHub tab"])
    })
}

pub fn askpass_main(prompt: &str) -> i32 {
    match askpass_response(prompt) {
        Ok(value) => {
            println!("{value}");
            0
        }
        Err(_) => {
            eprintln!("Rama Git Inspector could not retrieve GitHub credentials from Keychain.");
            1
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_answers_prompts_for_the_exact_github_host() {
        assert!(!askpass_prompt_is_github(
            "Password for 'https://gitlab.com':"
        ));
        assert!(!askpass_prompt_is_github(
            "Password for 'https://github.com@evil.invalid':"
        ));
        assert!(!askpass_prompt_is_github(
            "Password for 'https://github.com.evil.invalid':"
        ));
        assert!(!askpass_prompt_is_github(
            "Password for 'https://github.com:8443':"
        ));
        assert!(askpass_prompt_is_github(
            "Username for 'https://github.com':"
        ));
        assert!(askpass_prompt_is_github(
            "Password for 'https://x-access-token@github.com:443':"
        ));
    }

    #[test]
    fn recognizes_only_github_https_remotes_for_token_auth() {
        assert!(is_github_https_remote("https://github.com/octo/repo.git"));
        assert!(is_github_https_remote(
            "https://github.com:443/octo/repo.git"
        ));
        assert!(!is_github_https_remote("git@github.com:octo/repo.git"));
        assert!(!is_github_https_remote("https://gitlab.com/octo/repo.git"));
        assert!(!is_github_https_remote("http://github.com/octo/repo.git"));
        assert!(!is_github_https_remote("https://github.com:8443/octo/repo.git"));
        assert!(!is_github_https_remote("https://user@github.com/octo/repo.git"));
        assert!(!is_github_https_remote(
            "https://github.com.evil.invalid/octo/repo.git"
        ));
    }
}
