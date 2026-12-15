//! Parsers for Git's machine-readable output formats.
//!
//! Human-readable Git output is never scraped. Each parser documents the exact
//! format it consumes and is unit-tested against captured output.

pub mod config;
pub mod log;
pub mod name_status;
pub mod refs;
pub mod status_v2;
pub mod worktree;
