//! Parser for `git worktree list --porcelain`.
//!
//! Records are blank-line separated blocks of `key value` lines.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct WorktreeRecord {
    pub path: String,
    pub head: Option<String>,
    pub branch: Option<String>,
    pub bare: bool,
    pub detached: bool,
    pub locked: bool,
    pub prunable: bool,
}

pub fn parse_worktrees(text: &str) -> Vec<WorktreeRecord> {
    let mut records = Vec::new();
    let mut current: Option<WorktreeRecord> = None;
    for line in text.lines() {
        if line.is_empty() {
            if let Some(r) = current.take() {
                records.push(r);
            }
            continue;
        }
        let (key, value) = line.split_once(' ').unwrap_or((line, ""));
        if key == "worktree" {
            if let Some(r) = current.take() {
                records.push(r);
            }
            current = Some(WorktreeRecord {
                path: value.to_string(),
                head: None,
                branch: None,
                bare: false,
                detached: false,
                locked: false,
                prunable: false,
            });
            continue;
        }
        if let Some(r) = current.as_mut() {
            match key {
                "HEAD" => r.head = Some(value.to_string()),
                "branch" => r.branch = Some(value.trim_start_matches("refs/heads/").to_string()),
                "bare" => r.bare = true,
                "detached" => r.detached = true,
                "locked" => r.locked = true,
                "prunable" => r.prunable = true,
                _ => {}
            }
        }
    }
    if let Some(r) = current {
        records.push(r);
    }
    records
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_main_and_linked_worktrees() {
        let text = "worktree /repo\nHEAD abc\nbranch refs/heads/main\n\n\
worktree /repo-feature\nHEAD def\ndetached\nlocked\n";
        let w = parse_worktrees(text);
        assert_eq!(w.len(), 2);
        assert_eq!(w[0].branch.as_deref(), Some("main"));
        assert!(w[1].detached && w[1].locked);
        assert_eq!(w[1].branch, None);
    }
}
