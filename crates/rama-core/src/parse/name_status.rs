//! Parser for `git diff-tree --name-status -r -z -M`.
//!
//! Records are NUL-separated tokens: a status token, then one path, or two
//! paths for renames and copies (`R100`, `C75`). Paths are never quoted in `-z`
//! mode, so unusual filenames survive unchanged.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ChangedFile {
    pub status: String,
    pub path: String,
    pub old_path: Option<String>,
}

pub fn parse_name_status(text: &str) -> Vec<ChangedFile> {
    let mut tokens = text.split('\0').filter(|t| !t.is_empty());
    let mut files = Vec::new();
    while let Some(status) = tokens.next() {
        let code = status.chars().next().unwrap_or('?');
        if matches!(code, 'R' | 'C') {
            let old = tokens.next().unwrap_or_default().to_string();
            let new = tokens.next().unwrap_or_default().to_string();
            files.push(ChangedFile {
                status: status.to_string(),
                path: new,
                old_path: Some(old),
            });
        } else {
            let path = tokens.next().unwrap_or_default().to_string();
            files.push(ChangedFile {
                status: status.to_string(),
                path,
                old_path: None,
            });
        }
    }
    files
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_modify_add_rename() {
        let files = parse_name_status("M\0src/a.rs\0A\0new file.txt\0R087\0old.md\0new.md\0");
        assert_eq!(files.len(), 3);
        assert_eq!(files[0].status, "M");
        assert_eq!(files[1].path, "new file.txt");
        assert_eq!(files[2].old_path.as_deref(), Some("old.md"));
        assert_eq!(files[2].path, "new.md");
    }
}
