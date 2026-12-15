//! Git version detection. The app requires Git 2.31 or newer, for
//! `--absolute-git-dir`, `--path-format=absolute`, and `GIT_CONFIG_COUNT`.

use crate::error::{CoreError, CoreResult, ErrorKind};
use crate::runner::GitRunner;
use std::path::Path;

pub const MINIMUM_GIT: (u32, u32, u32) = (2, 31, 0);

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, serde::Serialize)]
pub struct GitVersion {
    pub major: u32,
    pub minor: u32,
    pub patch: u32,
    pub raw: String,
}

/// Parses output such as `git version 2.43.0` or `git version 2.39.3 (Apple Git-146)`.
pub fn parse_git_version(text: &str) -> Option<GitVersion> {
    let number = text
        .split_whitespace()
        .find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit()))?;
    let mut parts = number.split('.').map(|p| {
        p.chars()
            .take_while(|c| c.is_ascii_digit())
            .collect::<String>()
    });
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|p| p.parse().ok()).unwrap_or(0);
    Some(GitVersion {
        major,
        minor,
        patch,
        raw: text.trim().to_string(),
    })
}

pub async fn detect(runner: &GitRunner) -> CoreResult<GitVersion> {
    let out = runner.run(Path::new("."), &["--version"]).await?;
    let version = parse_git_version(&out.stdout).ok_or_else(|| {
        CoreError::new(
            ErrorKind::GitMissing,
            "Could not read the installed Git version.",
        )
    })?;
    let found = (version.major, version.minor, version.patch);
    if found < MINIMUM_GIT {
        return Err(CoreError::new(
            ErrorKind::GitTooOld,
            format!(
                "Git {}.{}.{} or newer is required; found {}.",
                MINIMUM_GIT.0, MINIMUM_GIT.1, MINIMUM_GIT.2, version.raw
            ),
        )
        .with_actions(["Update Git"]));
    }
    Ok(version)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_plain_and_vendor_versions() {
        let v = parse_git_version("git version 2.43.0\n").unwrap();
        assert_eq!((v.major, v.minor, v.patch), (2, 43, 0));
        let v = parse_git_version("git version 2.39.3 (Apple Git-146)").unwrap();
        assert_eq!((v.major, v.minor, v.patch), (2, 39, 3));
        assert!(parse_git_version("nonsense").is_none());
    }
}

/// Result of the first-run check, shown to the user before anything else.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct GitCheck {
    pub installed: bool,
    pub version: Option<String>,
    pub supported: bool,
    pub minimum: String,
    pub message: String,
}

pub fn is_supported(version: &GitVersion) -> bool {
    (version.major, version.minor, version.patch) >= MINIMUM_GIT
}

/// Builds the check from a detection result, never failing: a missing Git is a
/// normal answer the UI can explain.
pub fn check_from(result: Result<GitVersion, CoreError>) -> GitCheck {
    let minimum = format!("{}.{}.{}", MINIMUM_GIT.0, MINIMUM_GIT.1, MINIMUM_GIT.2);
    match result {
        Ok(v) if is_supported(&v) => GitCheck {
            installed: true,
            version: Some(v.raw.clone()),
            supported: true,
            minimum,
            message: format!("{} detected.", v.raw),
        },
        Ok(v) => GitCheck {
            installed: true,
            version: Some(v.raw.clone()),
            supported: false,
            message: format!("{} is installed, but this app needs Git {minimum} or newer.", v.raw),
            minimum,
        },
        // The underlying error is logged by the caller; the user gets plain guidance.
        Err(_) => GitCheck {
            installed: false,
            version: None,
            supported: false,
            message: "Git was not found. Install Git 2.31 or newer (for example with Xcode Command Line Tools or Homebrew), then restart the app.".to_string(),
            minimum,
        },
    }
}

#[cfg(test)]
mod check_tests {
    use super::*;

    #[test]
    fn supported_versions_pass_and_old_ones_fail() {
        let new = parse_git_version("git version 2.43.0").unwrap();
        let old = parse_git_version("git version 2.20.1").unwrap();
        assert!(check_from(Ok(new)).supported);
        let c = check_from(Ok(old));
        assert!(!c.supported && c.installed);
        assert!(c.message.contains("2.31.0"));
    }

    #[test]
    fn missing_git_is_a_normal_answer() {
        let c = check_from(Err(CoreError::new(ErrorKind::GitMissing, "missing")));
        assert!(!c.installed);
        assert!(c.message.contains("Git was not found"));
    }
}
