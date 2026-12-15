//! Events sent to the frontend. Names are part of the IPC contract.

use serde::Serialize;
use tauri::{AppHandle, Emitter};

pub const PROGRESS: &str = "git-progress";
pub const REPO_CHANGED: &str = "repo-changed";

#[derive(Debug, Clone, Serialize)]
pub struct ProgressEvent {
    pub op_id: String,
    pub line: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct RepoChangedEvent {
    pub repo: String,
}

pub fn progress(app: &AppHandle, op_id: &str, line: &str) {
    let _ = app.emit(
        PROGRESS,
        ProgressEvent {
            op_id: op_id.to_string(),
            line: line.to_string(),
        },
    );
}

pub fn repo_changed(app: &AppHandle, repo: &str) {
    let _ = app.emit(
        REPO_CHANGED,
        RepoChangedEvent {
            repo: repo.to_string(),
        },
    );
}
