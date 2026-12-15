//! Recent repositories with pinning, stored as versioned JSON.
//!
//! The file contains paths and display names only. It never holds secrets.

use crate::error::{CoreError, CoreResult};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::{Path, PathBuf};

pub const SCHEMA_VERSION: u32 = 1;
pub const MAX_UNPINNED: usize = 20;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecentItem {
    pub path: String,
    pub name: String,
    pub pinned: bool,
    pub last_opened_unix: u64,
}

#[derive(Debug, Serialize, Deserialize)]
struct RecentFile {
    version: u32,
    items: Vec<RecentItem>,
}

pub struct RecentStore {
    file: PathBuf,
    items: Vec<RecentItem>,
}

impl RecentStore {
    /// Loads the store. A missing or unreadable file starts empty rather than failing startup.
    pub fn load(file: impl Into<PathBuf>) -> Self {
        let file = file.into();
        let items = fs::read_to_string(&file)
            .ok()
            .and_then(|text| serde_json::from_str::<RecentFile>(&text).ok())
            .filter(|f| f.version == SCHEMA_VERSION)
            .map(|f| f.items)
            .unwrap_or_default();
        Self { file, items }
    }

    pub fn list(&self) -> &[RecentItem] {
        &self.items
    }

    pub fn touch(&mut self, path: &str, name: &str, now_unix: u64) -> CoreResult<()> {
        let pinned = self
            .items
            .iter()
            .find(|i| i.path == path)
            .map(|i| i.pinned)
            .unwrap_or(false);
        self.items.retain(|i| i.path != path);
        self.items.insert(
            0,
            RecentItem {
                path: path.into(),
                name: name.into(),
                pinned,
                last_opened_unix: now_unix,
            },
        );
        self.trim();
        self.save()
    }

    pub fn set_pinned(&mut self, path: &str, pinned: bool) -> CoreResult<()> {
        let item = self
            .items
            .iter_mut()
            .find(|i| i.path == path)
            .ok_or_else(|| {
                CoreError::new(
                    crate::error::ErrorKind::NotFound,
                    "That repository is not in the recent list.",
                )
            })?;
        item.pinned = pinned;
        self.save()
    }

    pub fn remove(&mut self, path: &str) -> CoreResult<()> {
        self.items.retain(|i| i.path != path);
        self.save()
    }

    fn trim(&mut self) {
        // Keep all pinned items, plus the most recent unpinned ones.
        let mut unpinned = 0;
        self.items.retain(|i| {
            if i.pinned {
                true
            } else {
                unpinned += 1;
                unpinned <= MAX_UNPINNED
            }
        });
    }

    fn save(&self) -> CoreResult<()> {
        if let Some(parent) = self.file.parent() {
            fs::create_dir_all(parent)?;
        }
        let body = serde_json::to_string_pretty(&RecentFile {
            version: SCHEMA_VERSION,
            items: self.items.clone(),
        })
        .map_err(|e| {
            CoreError::new(
                crate::error::ErrorKind::Io,
                "Could not save the recent list.",
            )
            .with_details(e.to_string())
        })?;
        fs::write(&self.file, body)?;
        Ok(())
    }
}

pub fn file_name_for(path: &Path) -> String {
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn touch_moves_to_front_and_keeps_pins_across_reopen() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("recent.json");
        let mut store = RecentStore::load(&file);
        store.touch("/a", "a", 1).unwrap();
        store.touch("/b", "b", 2).unwrap();
        store.set_pinned("/a", true).unwrap();
        store.touch("/a", "a", 3).unwrap();

        let reloaded = RecentStore::load(&file);
        assert_eq!(reloaded.list()[0].path, "/a");
        assert!(reloaded.list()[0].pinned);
        assert_eq!(reloaded.list().len(), 2);
    }

    #[test]
    fn corrupt_file_starts_empty() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("recent.json");
        fs::write(&file, "{not json").unwrap();
        assert!(RecentStore::load(&file).list().is_empty());
    }
}
