//! Owners, repository name validation, and repository creation.

use super::client::GitHubClient;
use super::models::{CreateRepoBody, GitHubUser, Owner, OwnerKind, RepoResponse};
use crate::error::{CoreError, CoreResult, ErrorKind};

#[derive(serde::Deserialize)]
struct OrgSummary {
    login: String,
}

/// Lists the account and the organizations it belongs to. Organizations where
/// the member cannot create repositories are still listed; creation then fails
/// with a plain-language explanation, which is shown in the wizard.
pub async fn list_owners(client: &GitHubClient) -> CoreResult<(GitHubUser, Vec<Owner>)> {
    let user: GitHubUser = client.get("/user").await?;
    let orgs: Vec<OrgSummary> = client.get("/user/orgs?per_page=100").await?;
    let mut owners = vec![Owner {
        login: user.login.clone(),
        kind: OwnerKind::User,
    }];
    owners.extend(orgs.into_iter().map(|o| Owner {
        login: o.login,
        kind: OwnerKind::Organization,
    }));
    Ok((user, owners))
}

/// GitHub repository names: 1 to 100 characters from A-Z, a-z, 0-9, '.', '-', '_'.
pub fn validate_repo_name(name: &str) -> CoreResult<()> {
    let trimmed = name.trim();
    if trimmed != name {
        return Err(CoreError::invalid(
            "Remove spaces around the repository name.",
        ));
    }
    if name.is_empty() || name.len() > 100 {
        return Err(CoreError::invalid(
            "Repository names must be 1 to 100 characters.",
        ));
    }
    if name == "." || name == ".." || name.to_ascii_lowercase().ends_with(".git") {
        return Err(CoreError::invalid("That repository name is reserved."));
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return Err(CoreError::invalid(
            "Use only letters, numbers, '.', '-' and '_' in the repository name.",
        ));
    }
    Ok(())
}

/// Creates an empty repository (no README, .gitignore, or license).
pub async fn create(
    client: &GitHubClient,
    owner: &Owner,
    name: &str,
    private: bool,
    description: Option<&str>,
) -> CoreResult<RepoResponse> {
    validate_repo_name(name)?;
    let body = CreateRepoBody {
        name,
        private,
        description,
        auto_init: false,
    };
    let path = match owner.kind {
        OwnerKind::User => "/user/repos".to_string(),
        OwnerKind::Organization => format!("/orgs/{}/repos", owner.login),
    };
    client
        .post::<_, RepoResponse>(&path, &body)
        .await
        .map_err(|e| match e.kind {
            ErrorKind::Permission => e.with_actions([
                "Ask an organization owner whether members can create repositories",
                "Choose your personal account instead",
            ]),
            _ => e,
        })
}

/// Returns the repository if it exists, `None` if GitHub reports 404.
pub async fn find(
    client: &GitHubClient,
    owner: &str,
    name: &str,
) -> CoreResult<Option<RepoResponse>> {
    match client
        .get::<RepoResponse>(&format!("/repos/{owner}/{name}"))
        .await
    {
        Ok(repo) => Ok(Some(repo)),
        Err(e) if e.kind == ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repo_name_rules() {
        assert!(validate_repo_name("git-inspector_app.v2").is_ok());
        assert!(validate_repo_name("has space").is_err());
        assert!(validate_repo_name("thing.git").is_err());
        assert!(validate_repo_name("..").is_err());
        assert!(validate_repo_name(&"a".repeat(101)).is_err());
    }
}
