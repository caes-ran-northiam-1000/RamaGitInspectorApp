//! Rama Git Inspector engine.
//!
//! Everything that touches Git or GitHub lives here, with no GUI dependency, so
//! it can be tested against real temporary repositories on any machine. The
//! Tauri shell in `src-tauri` is a thin command layer over this crate.
//!
//! Boundary rule (see `docs/architecture/git-boundary.md`): mutations and any
//! read that gates a mutation go through the Git CLI via `GitRunner`. Machine
//! formats only (`--porcelain=v2 -z`, `--format` with explicit separators).

pub mod bisect;
pub mod branches;
pub mod commits;
pub mod config;
pub mod conflicts;
pub mod diff;
pub mod error;
pub mod files;
pub mod github;
pub mod github_cli;
pub mod health;
pub mod history;
pub mod journal;
pub mod lfs;
pub mod migration;
pub mod operations;
pub mod parse;
pub mod partial;
pub mod quality;
pub mod rebase;
pub mod recent;
pub mod redact;
pub mod remotes;
pub mod repository;
pub mod runner;
pub mod safety;
pub mod stashes;
pub mod status;
pub mod submodules;
pub mod sync;
pub mod tags;
pub mod tasks;
pub mod version;
pub mod watch;
pub mod worktrees;

pub mod locks;

pub use error::{CoreError, CoreResult, ErrorKind};
pub use journal::Journal;
pub use runner::GitRunner;
