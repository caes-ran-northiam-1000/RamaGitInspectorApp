//! Parser for `git for-each-ref` output using the format produced by
//! `branches::FORMAT` and `tags::FORMAT`.
//!
//! Records are newline-terminated. Fields are separated by a literal TAB. Ref
//! names cannot contain tabs or newlines, and the subject is the last field,
//! so `splitn` keeps tabs inside subjects intact.

use serde::Serialize;

pub const FIELD_SEP: char = '\t';

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RefRecord {
    pub full_name: String,
    pub short_name: String,
    pub oid: String,
    pub upstream: Option<String>,
    pub ahead: u32,
    pub behind: u32,
    pub gone: bool,
    pub is_current: bool,
    pub committed_unix: u64,
    pub subject: String,
}

/// Parses a `track` field such as `[ahead 2, behind 1]`, `[gone]`, or empty.
pub fn parse_track(track: &str) -> (u32, u32, bool) {
    let inner = track.trim().trim_start_matches('[').trim_end_matches(']');
    let mut ahead = 0;
    let mut behind = 0;
    let mut gone = false;
    for part in inner.split(',') {
        let part = part.trim();
        if let Some(n) = part.strip_prefix("ahead ") {
            ahead = n.trim().parse().unwrap_or(0);
        } else if let Some(n) = part.strip_prefix("behind ") {
            behind = n.trim().parse().unwrap_or(0);
        } else if part == "gone" {
            gone = true;
        }
    }
    (ahead, behind, gone)
}

pub fn parse_for_each_ref(text: &str) -> Vec<RefRecord> {
    text.lines()
        .filter(|l| !l.is_empty())
        .filter_map(|line| {
            let f: Vec<&str> = line.splitn(8, FIELD_SEP).collect();
            if f.len() < 8 {
                return None;
            }
            let upstream = Some(f[3].to_string()).filter(|s| !s.is_empty());
            let (ahead, behind, gone) = parse_track(f[4]);
            Some(RefRecord {
                full_name: f[0].to_string(),
                short_name: f[1].to_string(),
                oid: f[2].to_string(),
                upstream,
                ahead,
                behind,
                gone,
                is_current: f[5].trim() == "*",
                committed_unix: f[6].parse().unwrap_or(0),
                subject: f[7].to_string(),
            })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_track_variants() {
        assert_eq!(parse_track("[ahead 2, behind 1]"), (2, 1, false));
        assert_eq!(parse_track("[behind 4]"), (0, 4, false));
        assert_eq!(parse_track("[gone]"), (0, 0, true));
        assert_eq!(parse_track(""), (0, 0, false));
    }

    #[test]
    fn parses_records_and_keeps_tabs_in_subject() {
        let text =
            "refs/heads/main\tmain\tabc123\torigin/main\t[ahead 1]\t*\t1700000000\tfix:\tcolumns\n\
refs/heads/dev\tdev\tdef456\t\t\t \t1700000100\tplain\n";
        let refs = parse_for_each_ref(text);
        assert_eq!(refs.len(), 2);
        assert!(refs[0].is_current);
        assert_eq!(refs[0].ahead, 1);
        assert_eq!(refs[0].subject, "fix:\tcolumns");
        assert_eq!(refs[1].upstream, None);
        assert!(!refs[1].is_current);
    }
}
