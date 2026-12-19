//! GitHub integration: sign-in (device flow), token storage, REST calls, and
//! repository creation. GitHub is optional; nothing here is needed for local work.

pub mod auth;
pub mod collaboration;
pub mod client;
pub mod device_flow;
pub mod models;
pub mod repos;
pub mod token;

pub use client::GitHubClient;
pub use models::{DeviceCode, GitHubUser, Owner, OwnerKind, RepoResponse};
pub use token::{KeyringTokenStore, MemoryTokenStore, TokenStore};
