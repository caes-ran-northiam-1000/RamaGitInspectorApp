//! Tauri command layer. Handlers authorize the path, take the repository lock for
//! writes, call `rama-core`, and emit `repo-changed` after mutations. They hold
//! no business logic of their own.

pub mod advanced;
pub mod branches;
pub mod bisect;
pub mod commits;
pub mod environment;
pub mod files;
pub mod github;
pub mod github_cli;
pub mod github_oauth;
pub mod health;
pub mod history;
pub mod journal;
pub mod recovery;
pub mod remotes;
pub mod repository;
pub mod stashes;
pub mod status;
pub mod sync;
pub mod tags;
pub mod worktrees;

pub type CmdResult<T> = Result<T, rama_core::CoreError>;
