//! GitHub collaboration data contracts.
//!
//! GitHub API access is delegated to the user's local GitHub CLI session.
//! Git transport is delegated to local Git and its configured credential helper
//! or SSH agent. Rama does not register a GitHub App or store an OAuth token.

pub mod collaboration;
pub mod models;

pub use models::{GitHubUser, Owner, OwnerKind, RepoResponse};
