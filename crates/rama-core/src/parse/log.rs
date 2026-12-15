//! Parser for `git log` output produced with `LOG_FORMAT` and `-z`.
//!
//! Each commit is one NUL-terminated record. Fields are separated by the ASCII
//! unit separator (0x1F), which cannot appear in commit metadata.

use serde::Serialize;

pub const FIELD_SEP: char = '\u{1f}';

/// Fields: %H, %P, %an, %ae, %at, %D, %G?, %s
pub const LOG_FORMAT: &str = "%H\u{1f}%P\u{1f}%an\u{1f}%ae\u{1f}%at\u{1f}%D\u{1f}%G?\u{1f}%s";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CommitSummary {
    pub sha: String,
    pub short_sha: String,
    pub parents: Vec<String>,
    pub author_name: String,
    pub author_email: String,
    pub author_unix: i64,
    pub refs: Vec<String>,
    /// Git's signature status letter: G good, B bad, U untrusted, X expired,
    /// Y expired key, R revoked, E cannot check, N none.
    pub signature: String,
    pub subject: String,
}

pub fn parse_decorations(decorate: &str) -> Vec<String> {
    decorate
        .split(", ")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|s| s.strip_prefix("HEAD -> ").unwrap_or(s).to_string())
        .collect()
}

pub fn parse_log(text: &str) -> Vec<CommitSummary> {
    text.split('\0')
        .map(|r| r.trim_matches('\n'))
        .filter(|r| !r.is_empty())
        .filter_map(|record| {
            let f: Vec<&str> = record.splitn(8, FIELD_SEP).collect();
            if f.len() < 8 {
                return None;
            }
            let sha = f[0].to_string();
            Some(CommitSummary {
                short_sha: sha.chars().take(7).collect(),
                sha,
                parents: f[1].split_whitespace().map(str::to_string).collect(),
                author_name: f[2].to_string(),
                author_email: f[3].to_string(),
                author_unix: f[4].parse().unwrap_or(0),
                refs: parse_decorations(f[5]),
                signature: f[6].to_string(),
                subject: f[7].to_string(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_commits_with_decorations_and_parents() {
        let text = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\u{1f}bbbb cccc\u{1f}Ada\u{1f}ada@example.com\u{1f}1700000000\u{1f}HEAD -> main, origin/main, tag: v1.0\u{1f}N\u{1f}Merge: fix | things\0\
dddddddddddddddddddddddddddddddddddddddd\u{1f}\u{1f}Bob\u{1f}bob@example.com\u{1f}1690000000\u{1f}\u{1f}G\u{1f}Initial\0";
        let commits = parse_log(text);
        assert_eq!(commits.len(), 2);
        assert_eq!(commits[0].short_sha, "aaaaaaa");
        assert_eq!(commits[0].parents, vec!["bbbb", "cccc"]);
        assert_eq!(commits[0].refs, vec!["main", "origin/main", "tag: v1.0"]);
        assert_eq!(commits[0].subject, "Merge: fix | things");
        assert!(commits[1].parents.is_empty());
        assert!(commits[1].refs.is_empty());
        assert_eq!(commits[1].signature, "G");
    }
}
