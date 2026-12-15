//! Operation journal: a local, redacted record of every Git command the app runs.
//!
//! Entries are kept in a bounded in-memory ring and appended to a JSON-lines
//! file when a path is configured. The file is rotated once it exceeds
//! `MAX_FILE_BYTES`. Nothing leaves the machine.

use crate::error::CoreResult;
use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_FILE_BYTES: u64 = 2 * 1024 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct JournalEntry {
    pub at_unix: u64,
    pub repo: Option<String>,
    pub args: Vec<String>,
    pub duration_ms: u64,
    pub exit_code: Option<i32>,
    pub summary: String,
    pub op_id: Option<String>,
}

pub struct Journal {
    entries: Mutex<VecDeque<JournalEntry>>,
    capacity: usize,
    file: Option<PathBuf>,
}

impl Journal {
    pub fn in_memory(capacity: usize) -> Self {
        Self {
            entries: Mutex::new(VecDeque::new()),
            capacity,
            file: None,
        }
    }

    pub fn with_file(path: impl Into<PathBuf>, capacity: usize) -> Self {
        Self {
            entries: Mutex::new(VecDeque::new()),
            capacity,
            file: Some(path.into()),
        }
    }

    pub fn record(&self, entry: JournalEntry) {
        if let Some(path) = &self.file {
            // Journal failures must never break the operation being journaled.
            let _ = append_line(path, &entry);
        }
        let mut entries = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        if entries.len() == self.capacity {
            entries.pop_front();
        }
        entries.push_back(entry);
    }

    /// Most recent entries first.
    pub fn recent(&self, limit: usize) -> Vec<JournalEntry> {
        let entries = self.entries.lock().unwrap_or_else(|e| e.into_inner());
        entries.iter().rev().take(limit).cloned().collect()
    }

    pub fn export_to(&self, destination: &Path) -> CoreResult<usize> {
        let entries = self.recent(usize::MAX);
        let mut out = String::new();
        for e in entries.iter().rev() {
            out.push_str(&serde_json::to_string(e).unwrap_or_default());
            out.push('\n');
        }
        fs::write(destination, out)?;
        Ok(entries.len())
    }
}

pub fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn append_line(path: &Path, entry: &JournalEntry) -> std::io::Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }
    if fs::metadata(path)
        .map(|m| m.len() > MAX_FILE_BYTES)
        .unwrap_or(false)
    {
        let rotated = path.with_extension("jsonl.1");
        let _ = fs::rename(path, rotated);
    }
    let mut file = OpenOptions::new().create(true).append(true).open(path)?;
    let line = serde_json::to_string(entry).unwrap_or_default();
    writeln!(file, "{line}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(n: u64) -> JournalEntry {
        JournalEntry {
            at_unix: n,
            repo: None,
            args: vec!["status".into()],
            duration_ms: 1,
            exit_code: Some(0),
            summary: String::new(),
            op_id: None,
        }
    }

    #[test]
    fn keeps_only_capacity_and_returns_newest_first() {
        let j = Journal::in_memory(2);
        j.record(entry(1));
        j.record(entry(2));
        j.record(entry(3));
        let recent = j.recent(10);
        assert_eq!(recent.len(), 2);
        assert_eq!(recent[0].at_unix, 3);
        assert_eq!(recent[1].at_unix, 2);
    }
}
