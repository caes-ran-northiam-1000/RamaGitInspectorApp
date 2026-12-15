//! Parser for `git config --show-origin --list`.
//!
//! Each line is `<origin>\t<key>=<value>`, where origin is `file:<path>`,
//! `command line:`, or `standard input:`. Values may contain `=`, so only the
//! first `=` separates key from value.

use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct ConfigEntry {
    pub key: String,
    pub value: String,
    pub origin: String,
    /// Scope inferred from the origin path: `system`, `global`, `local`, `worktree`, `include`, or `other`.
    pub scope: String,
}

pub fn parse_show_origin(text: &str, repo_git_dir: Option<&str>) -> Vec<ConfigEntry> {
    text.lines()
        .filter_map(|line| {
            let (origin, kv) = line.split_once('\t')?;
            let (key, value) = kv.split_once('=').unwrap_or((kv, ""));
            let origin = origin.strip_prefix("file:").unwrap_or(origin).to_string();
            Some(ConfigEntry {
                key: key.to_string(),
                value: value.to_string(),
                scope: infer_scope(&origin, repo_git_dir),
                origin,
            })
        })
        .collect()
}

fn infer_scope(origin: &str, repo_git_dir: Option<&str>) -> String {
    if origin.starts_with("command line") {
        "other".into()
    } else if let Some(dir) = repo_git_dir {
        if origin.starts_with(dir) && origin.ends_with("config") {
            return "local".into();
        }
        scope_from_path(origin)
    } else {
        scope_from_path(origin)
    }
}

fn scope_from_path(origin: &str) -> String {
    if origin.contains("/etc/") {
        "system".into()
    } else if origin.ends_with(".gitconfig") || origin.contains(".config/git") {
        "global".into()
    } else {
        "include".into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn splits_key_value_and_infers_scope() {
        let text = "file:/Users/a/.gitconfig\tuser.name=Ada\n\
file:/repo/.git/config\tremote.origin.url=https://x/y?a=b\n";
        let entries = parse_show_origin(text, Some("/repo/.git"));
        assert_eq!(entries[0].key, "user.name");
        assert_eq!(entries[0].scope, "global");
        assert_eq!(entries[1].value, "https://x/y?a=b");
        assert_eq!(entries[1].scope, "local");
    }
}
