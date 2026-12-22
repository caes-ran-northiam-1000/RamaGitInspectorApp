//! Repository health and conservative local secret-exposure checks.
//!
//! The scan is intentionally bounded: it examines tracked and non-ignored
//! untracked regular files, never follows symlinks, never returns secret
//! material, and reports paths plus remediation guidance only.

use crate::branches;
use crate::error::{CoreError, CoreResult};
use crate::remotes;
use crate::runner::{GitRunner, RunOptions};
use crate::status;
use crate::tags;
use serde::Serialize;
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Component, Path, PathBuf};

const MAX_SCAN_FILES: usize = 2_000;
const MAX_SCAN_BYTES: u64 = 24 * 1024 * 1024;
const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;
const MAX_INDEX_PATH_ARGUMENT_BYTES: usize = 128 * 1024;
const SECRET_PATTERN: &str = r"-----BEGIN (OPENSSH|RSA|EC|DSA)? ?PRIVATE KEY-----|AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{40,}|xoxb-[A-Za-z0-9-]{30,}";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum FindingSeverity {
    Critical,
    Warning,
    Info,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct SecurityFinding {
    pub code: String,
    pub severity: FindingSeverity,
    pub title: String,
    pub path: Option<String>,
    pub detail: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RepositoryHealth {
    pub branch: Option<String>,
    pub commit_count: u64,
    pub local_branches: usize,
    pub remote_branches: usize,
    pub remote_count: usize,
    pub tag_count: usize,
    pub tracked_files: usize,
    pub staged_files: usize,
    pub unstaged_files: usize,
    pub untracked_files: usize,
    pub conflicted_files: usize,
    pub shallow: bool,
    pub object_store_bytes: u64,
    pub scan_incomplete: bool,
    pub findings: Vec<SecurityFinding>,
}

fn finding(
    code: &str,
    severity: FindingSeverity,
    title: &str,
    path: Option<&str>,
    detail: &str,
    recommendation: &str,
) -> SecurityFinding {
    SecurityFinding {
        code: code.to_string(),
        severity,
        title: title.to_string(),
        path: path.map(str::to_string),
        detail: detail.to_string(),
        recommendation: recommendation.to_string(),
    }
}

fn sensitive_filename(path: &str) -> Option<&'static str> {
    let name = path.rsplit('/').next().unwrap_or(path).to_ascii_lowercase();
    if name == ".env"
        || (name.starts_with(".env.")
            && ![".env.example", ".env.sample", ".env.template", ".env.test"]
                .contains(&name.as_str()))
    {
        return Some("Environment files often contain application credentials.");
    }
    if matches!(
        name.as_str(),
        "id_rsa" | "id_ed25519" | "id_ecdsa" | "id_dsa"
    ) || name.ends_with(".pem")
        || name.ends_with(".key")
        || name.ends_with(".p12")
        || name.ends_with(".pfx")
        || name == "service-account.json"
        || name == "credentials.json"
    {
        return Some("This filename commonly identifies a private key or credential file.");
    }
    None
}

fn has_high_confidence_secret(content: &str) -> Option<&'static str> {
    let upper = content.to_ascii_uppercase();
    if upper.contains("-----BEGIN OPENSSH PRIVATE KEY-----")
        || upper.contains("-----BEGIN RSA PRIVATE KEY-----")
        || upper.contains("-----BEGIN EC PRIVATE KEY-----")
        || upper.contains("-----BEGIN PRIVATE KEY-----")
        || upper.contains("-----BEGIN DSA PRIVATE KEY-----")
    {
        return Some("A private-key block appears in this file.");
    }

    for prefix in ["AKIA", "ASIA"] {
        for (index, _) in upper.match_indices(prefix) {
            let candidate = upper.as_bytes().get(index..index + 20);
            if candidate.is_some_and(|bytes| {
                bytes[4..]
                    .iter()
                    .all(|byte| byte.is_ascii_uppercase() || byte.is_ascii_digit())
            }) {
                return Some("A value matches the shape of an AWS access-key identifier.");
            }
        }
    }

    for prefix in ["ghp_", "gho_", "ghu_", "ghs_", "ghr_", "github_pat_"] {
        if content.match_indices(prefix).any(|(index, _)| {
            content[index + prefix.len()..]
                .chars()
                .take_while(|ch| ch.is_ascii_alphanumeric() || *ch == '_')
                .count()
                >= if prefix == "github_pat_" { 40 } else { 30 }
        }) {
            return Some("A value matches the shape of a GitHub access token.");
        }
    }

    if content.contains("xoxb-")
        && content.match_indices("xoxb-").any(|(index, _)| {
            content[index + 5..]
                .chars()
                .take_while(|ch| ch.is_ascii_alphanumeric() || *ch == '-')
                .count()
                >= 30
        })
    {
        return Some("A value matches the shape of a Slack bot token.");
    }
    None
}

fn nul_paths(stdout: &str) -> impl Iterator<Item = &str> {
    stdout.split('\0').filter(|path| !path.is_empty())
}

fn parse_object_size(stdout: &str) -> u64 {
    let mut values = BTreeMap::new();
    for line in stdout.lines() {
        if let Some((key, value)) = line.split_once(": ") {
            if let Ok(number) = value.trim().parse::<u64>() {
                values.insert(key, number);
            }
        }
    }
    values
        .get("size")
        .copied()
        .unwrap_or(0)
        .saturating_add(values.get("size-pack").copied().unwrap_or(0))
        .saturating_mul(1024)
}

fn has_symlink_component(root: &Path, relative: &Path) -> bool {
    let mut current = root.to_path_buf();
    for component in relative.components() {
        match component {
            Component::Normal(part) => current.push(part),
            Component::CurDir => continue,
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return true,
        }
        match std::fs::symlink_metadata(&current) {
            Ok(metadata) if metadata.file_type().is_symlink() => return true,
            Ok(_) => {}
            Err(_) => return false,
        }
    }
    false
}

fn scan_file(
    root: &Path,
    path: &str,
    tracked: bool,
    findings: &mut Vec<SecurityFinding>,
    bytes_scanned: &mut u64,
    incomplete: &mut bool,
) {
    if let Some(detail) = sensitive_filename(path) {
        findings.push(finding(
            if tracked { "tracked-sensitive-file" } else { "untracked-sensitive-file" },
            FindingSeverity::Warning,
            if tracked { "Credential-related file is tracked" } else { "Credential-related file is untracked" },
            Some(path),
            detail,
            if tracked {
                "Remove the credential from Git history, rotate the exposed credential, and add an appropriate ignore rule. Deleting the file in a later commit does not remove it from history."
            } else {
                "Do not stage this file. Move credentials to a secure store and add the filename or pattern to .gitignore."
            },
        ));
    }

    if *bytes_scanned >= MAX_SCAN_BYTES {
        *incomplete = true;
        return;
    }

    let relative = PathBuf::from(path);
    if crate::partial::validate_repo_path(path).is_err() {
        *incomplete = true;
        return;
    }
    if has_symlink_component(root, &relative) {
        *incomplete = true;
        return;
    }
    let candidate = root.join(relative);
    let Ok(metadata) = std::fs::symlink_metadata(&candidate) else {
        return;
    };
    if !metadata.file_type().is_file() {
        return;
    }
    if metadata.len() > MAX_FILE_BYTES {
        *incomplete = true;
        return;
    }
    let Ok(canonical) = std::fs::canonicalize(&candidate) else {
        return;
    };
    if !canonical.starts_with(root) {
        *incomplete = true;
        return;
    }
    if metadata.len().saturating_add(*bytes_scanned) > MAX_SCAN_BYTES {
        *incomplete = true;
        return;
    }
    let Ok(content) = std::fs::read(&canonical) else {
        return;
    };
    *bytes_scanned = bytes_scanned.saturating_add(content.len() as u64);
    if content.contains(&0) {
        return;
    }
    let text = String::from_utf8_lossy(&content);
    if let Some(detail) = has_high_confidence_secret(&text) {
        findings.push(finding(
            if tracked { "tracked-secret-pattern" } else { "untracked-secret-pattern" },
            if tracked { FindingSeverity::Critical } else { FindingSeverity::Warning },
            if tracked { "Possible credential in tracked content" } else { "Possible credential in untracked content" },
            Some(path),
            detail,
            if tracked {
                "Revoke or rotate the credential immediately, remove it from Git history, and use an OS keychain or external secret manager."
            } else {
                "Do not stage this file. Rotate the value if it has been used, and move it into a secure secret store."
            },
        ));
    }
}

pub async fn inspect(runner: &GitRunner, repo: &Path) -> CoreResult<RepositoryHealth> {
    let root = std::fs::canonicalize(repo).map_err(CoreError::from)?;
    let snapshot = status::snapshot(runner, &root).await?;
    let branch_list = branches::list(runner, &root).await?;
    let remote_list = remotes::list(runner, &root).await?;
    let tag_list = tags::list(runner, &root).await?;

    let commits = runner
        .run_with(
            &root,
            &["rev-list", "--count", "--all"],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let commit_count = commits.stdout.trim().parse().unwrap_or(0);

    let shallow = runner
        .run_with(
            &root,
            &["rev-parse", "--is-shallow-repository"],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?
        .stdout
        .trim()
        == "true";
    let objects = runner
        .run_with(
            &root,
            &["count-objects", "-v"],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    let object_store_bytes = parse_object_size(&objects.stdout);

    let tracked_output = runner.run(&root, &["ls-files", "--cached", "-z"]).await?;
    let untracked_output = runner
        .run(&root, &["ls-files", "--others", "--exclude-standard", "-z"])
        .await?;
    let tracked: BTreeSet<String> = nul_paths(&tracked_output.stdout)
        .map(str::to_string)
        .collect();
    let mut all: Vec<(String, bool)> = tracked.iter().map(|path| (path.clone(), true)).collect();
    for path in nul_paths(&untracked_output.stdout) {
        if !tracked.contains(path) {
            all.push((path.to_string(), false));
        }
    }

    let mut findings = Vec::new();
    if !root.join(".gitignore").is_file() {
        findings.push(finding(
            "missing-gitignore",
            FindingSeverity::Info,
            "No root .gitignore file",
            None,
            "Generated files, local settings and credentials may be added accidentally.",
            "Add a .gitignore appropriate to the repository's language and tooling.",
        ));
    }
    if remote_list
        .iter()
        .any(|remote| remote.fetch_url.to_ascii_lowercase().starts_with("http://"))
    {
        findings.push(finding(
            "insecure-http-remote",
            FindingSeverity::Warning,
            "A remote uses unencrypted HTTP",
            None,
            "Git traffic to an HTTP remote is not protected by TLS.",
            "Switch the remote to HTTPS or SSH after verifying the remote host.",
        ));
    }
    if branch_list
        .iter()
        .any(|branch| !branch.is_remote && branch.gone)
    {
        findings.push(finding(
            "gone-upstream",
            FindingSeverity::Warning,
            "A local branch tracks a missing remote branch",
            None,
            "At least one local branch reports that its configured upstream no longer exists.",
            "Review the branch and either set a new upstream or remove the stale tracking configuration.",
        ));
    }
    if shallow {
        findings.push(finding(
            "shallow-repository",
            FindingSeverity::Info,
            "Repository is a shallow clone",
            None,
            "History and some ancestry-based Git operations may be incomplete.",
            "Fetch additional history when you need full comparisons, blame or history rewriting.",
        ));
    }

    let mut bytes_scanned = 0u64;
    let mut scan_incomplete = all.len() > MAX_SCAN_FILES;
    for (path, is_tracked) in all.iter().take(MAX_SCAN_FILES) {
        scan_file(
            &root,
            path,
            *is_tracked,
            &mut findings,
            &mut bytes_scanned,
            &mut scan_incomplete,
        );
    }
    // Scan the index as well as the working tree. A secret may have been
    // staged and then removed from the visible file before this inspection.
    // -l ensures Git returns filenames only; matching content is never emitted.
    let mut staged_args = vec![
        "grep".to_string(),
        "--cached".to_string(),
        "-I".to_string(),
        "-l".to_string(),
        "-z".to_string(),
        "-E".to_string(),
        "-e".to_string(),
        SECRET_PATTERN.to_string(),
        "--".to_string(),
    ];
    let mut index_path_bytes = 0usize;
    for path in tracked.iter().take(MAX_SCAN_FILES) {
        let next_size = path.len().saturating_add(1);
        if index_path_bytes.saturating_add(next_size) > MAX_INDEX_PATH_ARGUMENT_BYTES {
            scan_incomplete = true;
            break;
        }
        index_path_bytes += next_size;
        staged_args.push(path.clone());
    }
    if tracked.len() > MAX_SCAN_FILES {
        scan_incomplete = true;
    }
    let staged_scan = runner
        .run_with(
            &root,
            &staged_args,
            RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if staged_scan.exit_code > 1 {
        scan_incomplete = true;
    } else {
        for path in nul_paths(&staged_scan.stdout) {
            if !findings.iter().any(|item| {
                item.path.as_deref() == Some(path) && item.code.contains("secret-pattern")
            }) {
                findings.push(finding(
                    "staged-secret-pattern",
                    FindingSeverity::Critical,
                    "Possible credential in staged content",
                    Some(path),
                    "A high-confidence credential pattern exists in the Git index; it may differ from the working-tree file.",
                    "Do not push this commit. Revoke or rotate the credential, remove it from the index and Git history, then use a secure secret store.",
                ));
            }
        }
    }

    if scan_incomplete {
        findings.push(finding(
            "scan-incomplete",
            FindingSeverity::Warning,
            "Security scan was bounded",
            None,
            "Some files were not inspected because the safety limits for file count or total bytes were reached, or a file could not be safely inspected.",
            "Review the remaining files manually or scan a smaller repository scope.",
        ));
    }
    findings.sort_by_key(|item| match item.severity {
        FindingSeverity::Critical => 0,
        FindingSeverity::Warning => 1,
        FindingSeverity::Info => 2,
    });

    Ok(RepositoryHealth {
        branch: snapshot.branch.head,
        commit_count,
        local_branches: branch_list
            .iter()
            .filter(|branch| !branch.is_remote)
            .count(),
        remote_branches: branch_list.iter().filter(|branch| branch.is_remote).count(),
        remote_count: remote_list.len(),
        tag_count: tag_list.len(),
        tracked_files: tracked.len(),
        staged_files: snapshot.staged.len(),
        unstaged_files: snapshot.unstaged.len(),
        untracked_files: snapshot.untracked.len(),
        conflicted_files: snapshot.conflicted.len(),
        shallow,
        object_store_bytes,
        scan_incomplete,
        findings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn flags_private_keys_and_high_confidence_tokens_without_returning_values() {
        assert!(has_high_confidence_secret("-----BEGIN OPENSSH PRIVATE KEY-----").is_some());
        assert!(has_high_confidence_secret("token=ghp_abcdefghijklmnopqrstuvwxyz123456").is_some());
        assert!(has_high_confidence_secret("access=AKIA1234567890ABCDEF").is_some());
        assert!(has_high_confidence_secret("const example = 'not-a-credential'").is_none());
    }

    #[test]
    fn flags_sensitive_paths_but_allows_templates() {
        assert!(sensitive_filename(".env").is_some());
        assert!(sensitive_filename("config/credentials.json").is_some());
        assert!(sensitive_filename("keys/id_ed25519").is_some());
        assert!(sensitive_filename(".env.example").is_none());
        assert!(sensitive_filename("src/main.rs").is_none());
    }

    #[test]
    fn object_store_size_is_converted_from_kibibytes() {
        assert_eq!(parse_object_size("size: 2\nsize-pack: 10\n"), 12 * 1024);
    }

    #[cfg(unix)]
    #[test]
    fn refuses_symlinked_parent_components() {
        use std::os::unix::fs::symlink;

        let temp = tempfile::tempdir().unwrap();
        let root = temp.path().join("repo");
        let outside = temp.path().join("outside");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::create_dir_all(&outside).unwrap();
        std::fs::write(outside.join("secret.txt"), "not to be read").unwrap();
        symlink(&outside, root.join("linked")).unwrap();

        assert!(has_symlink_component(&root, Path::new("linked/secret.txt")));
        assert!(!has_symlink_component(&root, Path::new("ordinary.txt")));
    }
}
