//! Unified diff parsing.
//!
//! Turns `git diff` patch text into files, hunks, and lines. Each hunk keeps its
//! exact raw text so `partial::build_patch` can reassemble a patch containing
//! only the selected hunks. Hunk indices are stable for a given Git command.

use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum LineKind {
    Context,
    Add,
    Remove,
    NoNewline,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct DiffLine {
    pub kind: LineKind,
    pub old_no: Option<u32>,
    pub new_no: Option<u32>,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Hunk {
    pub index: usize,
    pub header: String,
    pub old_start: u32,
    pub old_lines: u32,
    pub new_start: u32,
    pub new_lines: u32,
    pub additions: u32,
    pub deletions: u32,
    pub lines: Vec<DiffLine>,
    #[serde(skip)]
    pub raw: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FileDiff {
    pub path: String,
    pub old_path: Option<String>,
    pub is_binary: bool,
    pub is_new: bool,
    pub is_deleted: bool,
    pub is_rename: bool,
    pub hunks: Vec<Hunk>,
    /// Everything before the first hunk: `diff --git`, mode, index, and ---/+++ lines.
    #[serde(skip)]
    pub header: String,
}

impl FileDiff {
    pub fn additions(&self) -> u32 {
        self.hunks.iter().map(|h| h.additions).sum()
    }
    pub fn deletions(&self) -> u32 {
        self.hunks.iter().map(|h| h.deletions).sum()
    }
}

pub fn parse_unified(text: &str) -> Vec<FileDiff> {
    let mut files: Vec<FileDiff> = Vec::new();
    let mut file: Option<FileDiff> = None;
    let mut hunk: Option<Hunk> = None;
    let mut old_no = 0u32;
    let mut new_no = 0u32;

    for raw_line in text.split_inclusive('\n') {
        let line = raw_line.trim_end_matches(['\n', '\r']);

        if line.starts_with("diff --git ") {
            finish_hunk(&mut file, &mut hunk);
            if let Some(f) = file.take() {
                files.push(f);
            }
            file = Some(FileDiff {
                path: path_from_diff_header(line),
                old_path: None,
                is_binary: false,
                is_new: false,
                is_deleted: false,
                is_rename: false,
                hunks: Vec::new(),
                header: raw_line.to_string(),
            });
            continue;
        }

        let Some(f) = file.as_mut() else { continue };

        if hunk.is_none() && !line.starts_with("@@ ") {
            f.header.push_str(raw_line);
            if let Some(rest) = line.strip_prefix("+++ ") {
                if rest != "/dev/null" {
                    let unquoted = unquote_path(rest);
                    f.path = unquoted.strip_prefix("b/").unwrap_or(&unquoted).to_string();
                }
            } else if let Some(rest) = line.strip_prefix("--- ") {
                if rest == "/dev/null" {
                    f.is_new = true;
                }
            } else if line.starts_with("new file mode") {
                f.is_new = true;
            } else if line.starts_with("deleted file mode") {
                f.is_deleted = true;
            } else if let Some(from) = line.strip_prefix("rename from ") {
                f.is_rename = true;
                f.old_path = Some(unquote_path(from));
            } else if line.starts_with("Binary files") || line.starts_with("GIT binary patch") {
                f.is_binary = true;
            }
            continue;
        }

        if line.starts_with("@@ ") {
            finish_hunk(&mut file, &mut hunk);
            let f = file.as_mut().expect("file exists");
            let index = f.hunks.len();
            let (os, ol, ns, nl) = parse_hunk_header(line);
            old_no = os;
            new_no = ns;
            hunk = Some(Hunk {
                index,
                header: line.to_string(),
                old_start: os,
                old_lines: ol,
                new_start: ns,
                new_lines: nl,
                additions: 0,
                deletions: 0,
                lines: Vec::new(),
                raw: raw_line.to_string(),
            });
            continue;
        }

        let Some(h) = hunk.as_mut() else { continue };
        h.raw.push_str(raw_line);
        let body = line.get(1..).unwrap_or("").to_string();
        match line.chars().next() {
            Some(' ') => {
                h.lines.push(DiffLine {
                    kind: LineKind::Context,
                    old_no: Some(old_no),
                    new_no: Some(new_no),
                    text: body,
                });
                old_no += 1;
                new_no += 1;
            }
            Some('+') => {
                h.additions += 1;
                h.lines.push(DiffLine {
                    kind: LineKind::Add,
                    old_no: None,
                    new_no: Some(new_no),
                    text: body,
                });
                new_no += 1;
            }
            Some('-') => {
                h.deletions += 1;
                h.lines.push(DiffLine {
                    kind: LineKind::Remove,
                    old_no: Some(old_no),
                    new_no: None,
                    text: body,
                });
                old_no += 1;
            }
            Some('\\') => {
                h.lines.push(DiffLine {
                    kind: LineKind::NoNewline,
                    old_no: None,
                    new_no: None,
                    text: line.to_string(),
                });
            }
            _ => {}
        }
    }

    finish_hunk(&mut file, &mut hunk);
    if let Some(f) = file.take() {
        files.push(f);
    }
    files
}

fn finish_hunk(file: &mut Option<FileDiff>, hunk: &mut Option<Hunk>) {
    if let (Some(f), Some(h)) = (file.as_mut(), hunk.take()) {
        f.hunks.push(h);
    }
}

fn path_from_diff_header(line: &str) -> String {
    // `diff --git a/x b/x`. Quoted names are handled by unquote_path.
    let rest = line.trim_start_matches("diff --git ");
    if let Some(idx) = rest.find(" b/") {
        return unquote_path(&rest[idx + 3..]);
    }
    unquote_path(rest)
}

fn parse_hunk_header(line: &str) -> (u32, u32, u32, u32) {
    // @@ -a,b +c,d @@ optional context
    let mut parts = line.split_whitespace();
    parts.next(); // "@@"
    let old = parts.next().unwrap_or("-0");
    let new = parts.next().unwrap_or("+0");
    let (os, ol) = parse_range(old.trim_start_matches('-'));
    let (ns, nl) = parse_range(new.trim_start_matches('+'));
    (os, ol, ns, nl)
}

fn parse_range(s: &str) -> (u32, u32) {
    match s.split_once(',') {
        Some((start, count)) => (start.parse().unwrap_or(0), count.parse().unwrap_or(0)),
        None => (s.parse().unwrap_or(0), 1),
    }
}

/// Reverses Git's C-style quoting for paths with special characters, such as
/// `"a\tb.txt"` or `"caf\303\251.txt"` (octal bytes for UTF-8).
pub fn unquote_path(raw: &str) -> String {
    let s = raw.trim();
    if !(s.starts_with('"') && s.ends_with('"') && s.len() >= 2) {
        return s.to_string();
    }
    let inner = &s[1..s.len() - 1];
    let bytes = inner.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'\\' && i + 1 < bytes.len() {
            let next = bytes[i + 1];
            match next {
                b'n' => {
                    out.push(b'\n');
                    i += 2;
                    continue;
                }
                b't' => {
                    out.push(b'\t');
                    i += 2;
                    continue;
                }
                b'r' => {
                    out.push(b'\r');
                    i += 2;
                    continue;
                }
                b'"' => {
                    out.push(b'"');
                    i += 2;
                    continue;
                }
                b'\\' => {
                    out.push(b'\\');
                    i += 2;
                    continue;
                }
                b'0'..=b'7' if i + 4 <= bytes.len() => {
                    let oct = &inner[i + 1..i + 4];
                    if let Ok(v) = u8::from_str_radix(oct, 8) {
                        out.push(v);
                        i += 4;
                        continue;
                    }
                }
                _ => {}
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    const SAMPLE: &str = "diff --git a/src/lib.rs b/src/lib.rs\n\
index 1111111..2222222 100644\n\
--- a/src/lib.rs\n\
+++ b/src/lib.rs\n\
@@ -1,3 +1,4 @@ fn main\n\
\x20one\n\
-two\n\
+TWO\n\
+three\n\
\x20four\n\
@@ -10,2 +11,2 @@\n\
-ten\n\
\\ No newline at end of file\n\
+TEN\n";

    #[test]
    fn parses_hunks_counts_and_line_numbers() {
        let files = parse_unified(SAMPLE);
        assert_eq!(files.len(), 1);
        let f = &files[0];
        assert_eq!(f.path, "src/lib.rs");
        assert_eq!(f.hunks.len(), 2);
        let h0 = &f.hunks[0];
        assert_eq!(
            (h0.old_start, h0.old_lines, h0.new_start, h0.new_lines),
            (1, 3, 1, 4)
        );
        assert_eq!((h0.additions, h0.deletions), (2, 1));
        assert_eq!(h0.lines[1].kind, LineKind::Remove);
        assert_eq!(h0.lines[1].old_no, Some(2));
        assert_eq!(h0.lines[3].new_no, Some(3));
        assert_eq!(h0.lines[4].new_no, Some(4));
        assert!(h0.raw.starts_with("@@ -1,3 +1,4 @@"));
        assert_eq!(f.hunks[1].index, 1);
        assert_eq!(f.hunks[1].lines[1].kind, LineKind::NoNewline);
    }

    #[test]
    fn detects_binary_new_and_quoted_paths() {
        let text = "diff --git a/img.png b/img.png\nnew file mode 100644\nindex 0000000..1111111\nBinary files /dev/null and b/img.png differ\n\
diff --git \"a/caf\\303\\251 \\\"x\\\".txt\" \"b/caf\\303\\251 \\\"x\\\".txt\"\n--- /dev/null\n+++ \"b/caf\\303\\251 \\\"x\\\".txt\"\n@@ -0,0 +1 @@\n+hi\n";
        let files = parse_unified(text);
        assert!(files[0].is_binary);
        assert!(files[0].is_new);
        assert!(files[0].hunks.is_empty());
        assert_eq!(files[1].path, "café \"x\".txt");
        assert!(files[1].is_new);
    }

    #[test]
    fn unquote_handles_escapes() {
        assert_eq!(unquote_path("\"tab\\there\""), "tab\there");
        assert_eq!(unquote_path("plain.txt"), "plain.txt");
    }
}
