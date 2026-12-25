//! Local repository quality and supply-chain policy checks.
use crate::error::CoreResult;
use crate::runner::GitRunner;
use serde::Serialize;
use std::collections::BTreeSet;
use std::fs;
use std::path::{Path, PathBuf};

const HISTORY_SECRET_PATTERN: &str = r"-----BEGIN (OPENSSH|RSA|EC|DSA)? ?PRIVATE KEY-----|AKIA[A-Z0-9]{16}|ASIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9_]{30,}|github_pat_[A-Za-z0-9_]{40,}|xoxb-[A-Za-z0-9-]{30,}";
const MAX_HISTORY_COMMITS: &str = "100";
const MAX_HISTORY_PATH_FINDINGS: usize = 25;

#[derive(Debug, Clone, Serialize)]
pub struct QualityFinding {
    pub severity: String,
    pub code: String,
    pub title: String,
    pub path: Option<String>,
    pub detail: String,
    pub recommendation: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RepositoryQuality {
    pub score: u8,
    pub manifest_count: usize,
    pub lockfile_count: usize,
    pub workflow_count: usize,
    pub findings: Vec<QualityFinding>,
}

fn add(
    rows: &mut Vec<QualityFinding>,
    severity: &str,
    code: &str,
    title: &str,
    path: Option<&str>,
    detail: &str,
    recommendation: &str,
) {
    rows.push(QualityFinding {
        severity: severity.to_string(),
        code: code.to_string(),
        title: title.to_string(),
        path: path.map(str::to_string),
        detail: detail.to_string(),
        recommendation: recommendation.to_string(),
    });
}

fn exists(root: &Path, name: &str) -> bool {
    root.join(name).is_file()
}

fn inspect_workflow(path: &Path, relative: &str, rows: &mut Vec<QualityFinding>) {
    let Ok(contents) = fs::read_to_string(path) else {
        return;
    };
    let lower = contents.to_ascii_lowercase();
    if lower.contains("permissions: write-all") {
        add(rows, "warning", "workflow-write-all", "Workflow grants broad write permissions", Some(relative),
            "A workflow declares permissions: write-all.",
            "Grant only the contents, pull-requests, issues or other permissions required by individual jobs.");
    }
    if lower.contains("pull_request_target") {
        add(rows, "warning", "workflow-pull-request-target", "Privileged pull_request_target workflow", Some(relative),
            "This trigger can run with elevated base-repository permissions for untrusted pull requests.",
            "Avoid checking out or executing untrusted pull-request code; use pull_request for build/test workflows.");
    }
    for line in contents.lines() {
        let value = line.trim();
        if let Some((_, action)) = value.split_once("uses:") {
            let action = action.trim().trim_matches(['\'', '"']);
            if !action.is_empty()
                && !action.starts_with("./")
                && !action.split('@').nth(1).is_some_and(|version| {
                    version.len() == 40 && version.bytes().all(|byte| byte.is_ascii_hexdigit())
                })
            {
                add(rows, "info", "workflow-action-unpinned", "GitHub Action is not pinned to a commit", Some(relative),
                    "At least one action reference uses a mutable version or tag.",
                    "Pin third-party and first-party actions to a reviewed 40-character commit SHA.");
                break;
            }
        }
    }
}

async fn inspect_recent_history(
    runner: &GitRunner,
    repo: &Path,
    findings: &mut Vec<QualityFinding>,
) -> CoreResult<()> {
    // -G scans added/removed lines; --name-only prevents any matching secret value
    // from being returned to Rama. The commit cap bounds the cost on large repos.
    let result = runner
        .run_with(
            repo,
            &[
                "log",
                "--all",
                "--format=",
                "--name-only",
                "-G",
                HISTORY_SECRET_PATTERN,
                "-n",
                MAX_HISTORY_COMMITS,
                "--",
            ],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if result.exit_code > 1 {
        return Ok(());
    }
    let paths: BTreeSet<&str> = result
        .stdout
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect();
    for path in paths.into_iter().take(MAX_HISTORY_PATH_FINDINGS) {
        add(findings, "critical", "historical-secret-pattern", "Possible credential pattern in recent Git history", Some(path),
            "A bounded scan of recent reachable commits found a changed line matching a high-confidence credential pattern. The matching content is never returned.",
            "Treat the credential as exposed: revoke or rotate it, remove it from affected history using a reviewed history rewrite, and force-push only under an approved recovery procedure.");
    }
    Ok(())
}

pub async fn inspect(runner: &GitRunner, repo: &Path) -> CoreResult<RepositoryQuality> {
    let mut findings = Vec::new();
    let manifest_names = [
        "package.json",
        "Cargo.toml",
        "pyproject.toml",
        "requirements.txt",
        "go.mod",
        "pom.xml",
        "build.gradle",
        "Gemfile",
        "composer.json",
    ];
    let lock_names = [
        "package-lock.json",
        "pnpm-lock.yaml",
        "yarn.lock",
        "bun.lock",
        "bun.lockb",
        "Cargo.lock",
        "poetry.lock",
        "uv.lock",
        "Pipfile.lock",
        "go.sum",
        "gradle.lockfile",
        "Gemfile.lock",
        "composer.lock",
    ];
    let manifests = manifest_names
        .iter()
        .filter(|name| exists(repo, name))
        .count();
    let locks = lock_names.iter().filter(|name| exists(repo, name)).count();

    if !["README.md", "README", "README.rst"]
        .iter()
        .any(|name| exists(repo, name))
    {
        add(&mut findings, "warning", "missing-readme", "Repository has no README", None,
            "A repository landing document was not found at its root.", "Add setup instructions, project purpose, verification commands and contribution guidance.");
    }
    if !["LICENSE", "LICENSE.md", "LICENSE.txt", "COPYING"]
        .iter()
        .any(|name| exists(repo, name))
    {
        add(
            &mut findings,
            "warning",
            "missing-license",
            "Repository license is missing",
            None,
            "No common root-level license file was found.",
            "Add the license that governs distribution and reuse of the project.",
        );
    }
    if !exists(repo, "SECURITY.md") {
        add(&mut findings, "info", "missing-security-policy", "No security policy is published", None,
            "GitHub's security policy file was not found.", "Add a SECURITY.md with private vulnerability-reporting instructions and supported-version policy.");
    }
    let has_lock = lock_names.iter().any(|name| exists(repo, name));
    if manifests > 0 && !has_lock {
        add(&mut findings, "warning", "missing-lockfile", "Dependency manifests have no recognized lockfile", None,
            "At least one dependency manifest exists but no common lockfile was detected.", "Commit the package-manager lockfile and use reproducible frozen/locked installs in CI.");
    }
    if !exists(repo, ".gitignore") {
        add(
            &mut findings,
            "info",
            "missing-gitignore",
            "No root .gitignore was found",
            None,
            "Generated artifacts and local files may be committed accidentally.",
            "Add project-specific rules for build output, caches, credentials and editor state.",
        );
    }

    let workflow_dir = repo.join(".github").join("workflows");
    let mut workflow_count = 0;
    if let Ok(entries) = fs::read_dir(&workflow_dir) {
        let mut paths: Vec<PathBuf> = entries
            .filter_map(Result::ok)
            .map(|entry| entry.path())
            .filter(|path| {
                path.is_file()
                    && matches!(
                        path.extension().and_then(|value| value.to_str()),
                        Some("yml" | "yaml")
                    )
            })
            .take(50)
            .collect();
        paths.sort();
        for path in paths {
            workflow_count += 1;
            let relative = path
                .strip_prefix(repo)
                .unwrap_or(&path)
                .to_string_lossy()
                .to_string();
            inspect_workflow(&path, &relative, &mut findings);
        }
    }

    let hook_path = runner
        .run_with(
            repo,
            &["config", "--get", "core.hooksPath"],
            crate::runner::RunOptions {
                allow_failure: true,
                ..Default::default()
            },
        )
        .await?;
    if hook_path.exit_code == 0 && !hook_path.stdout.trim().is_empty() {
        let value = hook_path.stdout.trim();
        let hooks = if Path::new(value).is_absolute() {
            PathBuf::from(value)
        } else {
            repo.join(value)
        };
        if hooks.is_dir() {
            for entry in fs::read_dir(&hooks)
                .into_iter()
                .flatten()
                .filter_map(Result::ok)
                .take(100)
            {
                let name = entry.file_name().to_string_lossy().to_string();
                if !name.starts_with('.') && entry.path().is_file() {
                    add(&mut findings, "info", "custom-git-hook", "Custom Git hook is configured", Some(value),
                        &format!("A hook file named {name} can run during Git operations."),
                        "Review hook contents and origin before trusting repository-provided setup.");
                    break;
                }
            }
        }
    }

    inspect_recent_history(runner, repo, &mut findings).await?;

    let critical = findings
        .iter()
        .filter(|item| item.severity == "critical")
        .count();
    let warning = findings
        .iter()
        .filter(|item| item.severity == "warning")
        .count();
    let score = 100_u8.saturating_sub(
        (critical * 25
            + warning * 10
            + findings
                .iter()
                .filter(|item| item.severity == "info")
                .count()
                * 2)
        .min(100) as u8,
    );
    Ok(RepositoryQuality {
        score,
        manifest_count: manifests,
        lockfile_count: locks,
        workflow_count,
        findings,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn flags_broad_workflow_permissions_and_mutable_action_refs() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("ci.yml");
        fs::write(
            &path,
            "permissions: write-all\nsteps:\n  - uses: actions/checkout@v4\n",
        )
        .unwrap();
        let mut findings = Vec::new();
        inspect_workflow(&path, ".github/workflows/ci.yml", &mut findings);
        assert!(findings
            .iter()
            .any(|item| item.code == "workflow-write-all"));
        assert!(findings
            .iter()
            .any(|item| item.code == "workflow-action-unpinned"));
    }

    #[test]
    fn flags_privileged_pull_request_target_trigger() {
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("danger.yml");
        fs::write(&path, "on: pull_request_target\n").unwrap();
        let mut findings = Vec::new();
        inspect_workflow(&path, ".github/workflows/danger.yml", &mut findings);
        assert!(findings
            .iter()
            .any(|item| item.code == "workflow-pull-request-target"));
    }
}
