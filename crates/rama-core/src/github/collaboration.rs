//! GitHub collaboration surface: repositories, issues and pull requests.
//!
//! Authentication is supplied by the caller from the OS keychain. No token,
//! request headers or response credentials are returned to frontend models.

use super::client::GitHubClient;
use crate::error::{CoreError, CoreResult};

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct GitHubRepository {
    pub full_name: String,
    pub html_url: String,
    pub description: Option<String>,
    pub private: bool,
    pub default_branch: Option<String>,
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct GitHubIssue {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub html_url: String,
    pub body: Option<String>,
    pub user: IssueAuthor,
    #[serde(default)]
    pub labels: Vec<IssueLabel>,
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct IssueAuthor {
    pub login: String,
    pub avatar_url: Option<String>,
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct IssueLabel {
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct GitHubPullRequest {
    pub number: u64,
    pub title: String,
    pub state: String,
    pub html_url: String,
    pub body: Option<String>,
    pub user: IssueAuthor,
    pub head: PullRequestRef,
    pub base: PullRequestRef,
    #[serde(default)]
    pub draft: bool,
    #[serde(default)]
    pub merged: bool,
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct PullRequestRef {
    #[serde(rename = "ref")]
    pub ref_name: String,
    pub sha: String,
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct CreatedIssue {
    pub number: u64,
    pub html_url: String,
    pub title: String,
    pub state: String,
}

#[derive(Debug, Clone, serde::Deserialize, serde::Serialize, PartialEq)]
pub struct CreatedPullRequest {
    pub number: u64,
    pub html_url: String,
    pub title: String,
    pub state: String,
    pub draft: bool,
}

#[derive(serde::Serialize)]
struct CreateIssueBody<'a> {
    title: &'a str,
    body: &'a str,
}

#[derive(serde::Serialize)]
struct CreatePullRequestBody<'a> {
    title: &'a str,
    head: &'a str,
    base: &'a str,
    body: &'a str,
    draft: bool,
}

fn validate_repo_name(full_name: &str) -> CoreResult<(&str, &str)> {
    let Some((owner, name)) = full_name.split_once('/') else {
        return Err(CoreError::invalid(
            "Choose a GitHub repository in owner/name format.",
        ));
    };
    if owner.is_empty()
        || owner.len() > 39
        || !owner
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
        || owner.starts_with('-')
        || owner.ends_with('-')
        || name.starts_with('-')
        || name.is_empty()
        || name.len() > 100
        || name == "."
        || name == ".."
        || name.to_ascii_lowercase().ends_with(".git")
        || name.contains('/')
        || !name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_'))
    {
        return Err(CoreError::invalid(
            "That GitHub repository name is not valid.",
        ));
    }
    Ok((owner, name))
}

fn validate_text(value: &str, label: &str, max: usize) -> CoreResult<()> {
    if value.trim().is_empty() || value.len() > max || value.contains('\0') {
        return Err(CoreError::invalid(format!(
            "Enter a valid {label} (maximum {max} characters)."
        )));
    }
    Ok(())
}

fn validate_state(state: &str) -> CoreResult<()> {
    if matches!(state, "open" | "closed" | "all") {
        Ok(())
    } else {
        Err(CoreError::invalid("Choose open, closed or all."))
    }
}

pub async fn repositories(client: &GitHubClient) -> CoreResult<Vec<GitHubRepository>> {
    client
        .get("/user/repos?sort=updated&per_page=100&type=all")
        .await
}

pub async fn issues(
    client: &GitHubClient,
    repository: &str,
    state: &str,
) -> CoreResult<Vec<GitHubIssue>> {
    let (owner, name) = validate_repo_name(repository)?;
    validate_state(state)?;
    let path = format!(
        "/repos/{owner}/{name}/issues?state={state}&per_page=100&sort=updated&direction=desc"
    );
    // GitHub's issues endpoint also returns pull requests. They have a
    // pull_request member; filter those out for this typed issue list.
    #[derive(serde::Deserialize)]
    struct IssueOrPull {
        number: u64,
        title: String,
        state: String,
        html_url: String,
        body: Option<String>,
        user: IssueAuthor,
        #[serde(default)]
        labels: Vec<IssueLabel>,
        pull_request: Option<serde_json::Value>,
    }
    let records: Vec<IssueOrPull> = client.get(&path).await?;
    Ok(records
        .into_iter()
        .filter(|record| record.pull_request.is_none())
        .map(|record| GitHubIssue {
            number: record.number,
            title: record.title,
            state: record.state,
            html_url: record.html_url,
            body: record.body,
            user: record.user,
            labels: record.labels,
        })
        .collect())
}

pub async fn pull_requests(
    client: &GitHubClient,
    repository: &str,
    state: &str,
) -> CoreResult<Vec<GitHubPullRequest>> {
    let (owner, name) = validate_repo_name(repository)?;
    validate_state(state)?;
    let path = format!(
        "/repos/{owner}/{name}/pulls?state={state}&per_page=100&sort=updated&direction=desc"
    );
    client.get(&path).await
}

pub async fn create_issue(
    client: &GitHubClient,
    repository: &str,
    title: &str,
    body: &str,
) -> CoreResult<CreatedIssue> {
    let (owner, name) = validate_repo_name(repository)?;
    validate_text(title, "issue title", 256)?;
    if body.len() > 65_536 || body.contains('\0') {
        return Err(CoreError::invalid(
            "Issue body cannot exceed 65,536 characters.",
        ));
    }
    let path = format!("/repos/{owner}/{name}/issues");
    client
        .post(
            &path,
            &CreateIssueBody {
                title: title.trim(),
                body,
            },
        )
        .await
}

fn validate_pull_request_inputs(title: &str, head: &str, base: &str, body: &str) -> CoreResult<()> {
    validate_text(title, "pull request title", 256)?;
    validate_text(head, "head branch", 255)?;
    validate_text(base, "base branch", 255)?;
    if head.trim() == base.trim()
        || body.len() > 65_536
        || body.contains('\0')
        || head.contains('\n')
        || head.contains('\r')
        || base.contains('\n')
        || base.contains('\r')
    {
        return Err(CoreError::invalid(
            "The pull request branches or description are not valid.",
        ));
    }
    Ok(())
}

pub async fn create_pull_request(
    client: &GitHubClient,
    repository: &str,
    title: &str,
    head: &str,
    base: &str,
    body: &str,
    draft: bool,
) -> CoreResult<CreatedPullRequest> {
    let (owner, name) = validate_repo_name(repository)?;
    validate_pull_request_inputs(title, head, base, body)?;
    let path = format!("/repos/{owner}/{name}/pulls");
    client
        .post(
            &path,
            &CreatePullRequestBody {
                title: title.trim(),
                head: head.trim(),
                base: base.trim(),
                body,
                draft,
            },
        )
        .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_repository_identifiers_and_state_filters() {
        assert!(validate_repo_name("octocat/Hello-World").is_ok());
        assert!(validate_repo_name("owner/repo/subpath").is_err());
        assert!(validate_repo_name("-bad/repo").is_err());
        assert!(validate_repo_name("owner/--help").is_err());
        assert!(validate_state("open").is_ok());
        assert!(validate_state("everything").is_err());
    }

    #[test]
    fn rejects_invalid_titles_and_branch_inputs() {
        assert!(validate_text("A title", "issue title", 256).is_ok());
        assert!(validate_text(" ", "issue title", 256).is_err());
        assert!(validate_text(&"x".repeat(257), "issue title", 256).is_err());
        assert!(validate_pull_request_inputs("A change", "main ", " main", "").is_err());
        assert!(validate_pull_request_inputs("A change", "feature/x", "main", "").is_ok());
    }

    #[test]
    fn accepts_an_empty_repository_without_a_default_branch() {
        let repository: GitHubRepository = serde_json::from_str(
            r#"{"full_name":"octo/empty","html_url":"https://github.com/octo/empty","description":null,"private":true,"default_branch":null}"#,
        ).unwrap();
        assert_eq!(repository.default_branch, None);
    }

    #[test]
    fn repository_creation_response_accepts_an_empty_default_branch() {
        let repository: super::super::models::RepoResponse = serde_json::from_str(
            r#"{"full_name":"octo/empty","html_url":"https://github.com/octo/empty","clone_url":"https://github.com/octo/empty.git","ssh_url":"git@github.com:octo/empty.git","default_branch":null,"private":true}"#,
        ).unwrap();
        assert_eq!(repository.default_branch, None);
    }
}
