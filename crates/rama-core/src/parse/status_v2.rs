//! Parser for `git status --porcelain=v2 -z --branch`.
//!
//! Records are NUL-terminated. Renames and copies (`2`) are followed by one more
//! NUL-terminated token holding the original path. Format reference:
//! `git help status`, section "Porcelain Format Version 2".

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ChangeKind {
    Modified,
    Added,
    Deleted,
    Renamed,
    Copied,
    TypeChanged,
    Unmerged,
    Untracked,
}

impl ChangeKind {
    fn from_code(c: char) -> Option<ChangeKind> {
        Some(match c {
            'M' => ChangeKind::Modified,
            'A' => ChangeKind::Added,
            'D' => ChangeKind::Deleted,
            'R' => ChangeKind::Renamed,
            'C' => ChangeKind::Copied,
            'T' => ChangeKind::TypeChanged,
            'U' => ChangeKind::Unmerged,
            _ => return None,
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct EntryRecord {
    pub path: String,
    pub orig_path: Option<String>,
    /// Change recorded in the index (staged), if any.
    pub staged: Option<ChangeKind>,
    /// Change in the working tree (unstaged), if any.
    pub unstaged: Option<ChangeKind>,
    pub untracked: bool,
    pub conflicted: bool,
    pub submodule: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct BranchHeader {
    pub oid: Option<String>,
    pub head: Option<String>,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct ParsedStatus {
    pub branch: BranchHeader,
    pub entries: Vec<EntryRecord>,
}

pub fn parse(input: &str) -> ParsedStatus {
    let mut result = ParsedStatus::default();
    let mut tokens = input.split('\0').peekable();

    while let Some(token) = tokens.next() {
        if token.is_empty() {
            continue;
        }
        if let Some(rest) = token.strip_prefix("# ") {
            parse_branch_header(rest, &mut result.branch);
            continue;
        }
        let kind = token.chars().next().unwrap_or(' ');
        match kind {
            '1' => {
                // 1 XY sub mH mI mW hH hI <path>
                let fields: Vec<&str> = token.splitn(9, ' ').collect();
                if fields.len() < 9 {
                    continue;
                }
                let (staged, unstaged) = parse_xy(fields[1]);
                result.entries.push(EntryRecord {
                    path: fields[8].to_string(),
                    orig_path: None,
                    staged,
                    unstaged,
                    untracked: false,
                    conflicted: false,
                    submodule: fields[2].starts_with('S'),
                });
            }
            '2' => {
                // 2 XY sub mH mI mW hH hI Xscore <path>\0<origPath>
                let fields: Vec<&str> = token.splitn(10, ' ').collect();
                if fields.len() < 10 {
                    continue;
                }
                let orig = tokens.next().unwrap_or_default().to_string();
                let (staged, unstaged) = parse_xy(fields[1]);
                result.entries.push(EntryRecord {
                    path: fields[9].to_string(),
                    orig_path: Some(orig),
                    staged,
                    unstaged,
                    untracked: false,
                    conflicted: false,
                    submodule: fields[2].starts_with('S'),
                });
            }
            'u' => {
                // u XY sub m1 m2 m3 mW h1 h2 h3 <path>
                let fields: Vec<&str> = token.splitn(11, ' ').collect();
                if fields.len() < 11 {
                    continue;
                }
                result.entries.push(EntryRecord {
                    path: fields[10].to_string(),
                    orig_path: None,
                    staged: Some(ChangeKind::Unmerged),
                    unstaged: Some(ChangeKind::Unmerged),
                    untracked: false,
                    conflicted: true,
                    submodule: fields[2].starts_with('S'),
                });
            }
            '?' => {
                if let Some(path) = token.get(2..) {
                    result.entries.push(EntryRecord {
                        path: path.to_string(),
                        orig_path: None,
                        staged: None,
                        unstaged: Some(ChangeKind::Untracked),
                        untracked: true,
                        conflicted: false,
                        submodule: false,
                    });
                }
            }
            _ => {}
        }
    }
    result
}

fn parse_xy(xy: &str) -> (Option<ChangeKind>, Option<ChangeKind>) {
    let mut chars = xy.chars();
    let x = chars.next().unwrap_or('.');
    let y = chars.next().unwrap_or('.');
    (ChangeKind::from_code(x), ChangeKind::from_code(y))
}

fn parse_branch_header(rest: &str, header: &mut BranchHeader) {
    let mut parts = rest.splitn(2, ' ');
    let key = parts.next().unwrap_or_default();
    let value = parts.next().unwrap_or_default();
    match key {
        "branch.oid" => header.oid = Some(value.to_string()).filter(|v| v != "(initial)"),
        "branch.head" => header.head = Some(value.to_string()),
        "branch.upstream" => header.upstream = Some(value.to_string()),
        "branch.ab" => {
            for part in value.split_whitespace() {
                if let Some(n) = part.strip_prefix('+') {
                    header.ahead = n.parse().unwrap_or(0);
                } else if let Some(n) = part.strip_prefix('-') {
                    header.behind = n.parse().unwrap_or(0);
                }
            }
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_branch_header_and_mixed_entries() {
        let input = "# branch.oid 1111111111111111111111111111111111111111\0\
# branch.head main\0# branch.upstream origin/main\0# branch.ab +2 -1\0\
1 M. N... 100644 100644 100644 aaa bbb src/lib.rs\0\
1 .M N... 100644 100644 100644 aaa bbb docs/a b.md\0\
2 R. N... 100644 100644 100644 aaa bbb R100 new name.txt\0old name.txt\0\
u UU N... 100644 100644 100644 100644 a b c d e.txt\0\
? scratch/notes.txt\0";
        let parsed = parse(input);
        assert_eq!(parsed.branch.head.as_deref(), Some("main"));
        assert_eq!(parsed.branch.upstream.as_deref(), Some("origin/main"));
        assert_eq!((parsed.branch.ahead, parsed.branch.behind), (2, 1));
        assert_eq!(parsed.entries.len(), 5);

        assert_eq!(parsed.entries[0].staged, Some(ChangeKind::Modified));
        assert_eq!(parsed.entries[0].unstaged, None);

        assert_eq!(parsed.entries[1].path, "docs/a b.md");
        assert_eq!(parsed.entries[1].unstaged, Some(ChangeKind::Modified));

        assert_eq!(parsed.entries[2].path, "new name.txt");
        assert_eq!(parsed.entries[2].orig_path.as_deref(), Some("old name.txt"));
        assert_eq!(parsed.entries[2].staged, Some(ChangeKind::Renamed));

        assert!(parsed.entries[3].conflicted);
        assert!(parsed.entries[4].untracked);
        assert_eq!(parsed.entries[4].path, "scratch/notes.txt");
    }

    #[test]
    fn initial_commit_has_no_oid() {
        let parsed = parse("# branch.oid (initial)\0# branch.head main\0");
        assert_eq!(parsed.branch.oid, None);
        assert_eq!(parsed.branch.head.as_deref(), Some("main"));
    }
}
