//! Redaction of credentials from anything that may be logged or displayed.
//!
//! Covers URL userinfo (`https://user:pass@host`) and common GitHub, Slack and
//! AWS credential shapes.
const TOKEN_PREFIXES: [&str; 9] = [
    "ghp_",
    "gho_",
    "ghu_",
    "ghs_",
    "ghr_",
    "github_pat_",
    "xoxb-",
    "AKIA",
    "ASIA",
];

pub fn redact(input: &str) -> String {
    redact_tokens(&redact_url_userinfo(input))
}

pub fn redact_args<S: AsRef<str>>(args: &[S]) -> Vec<String> {
    args.iter().map(|a| redact(a.as_ref())).collect()
}

fn redact_url_userinfo(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut rest = input;
    while let Some(idx) = rest.find("://") {
        let (before, after_marker) = rest.split_at(idx + 3);
        out.push_str(before);
        let authority_end = after_marker
            .find(|c: char| c == '/' || c.is_whitespace())
            .unwrap_or(after_marker.len());
        let authority = &after_marker[..authority_end];
        match authority.rfind('@') {
            Some(at) if authority[..at].contains(':') || !authority[..at].is_empty() => {
                out.push_str("***@");
                out.push_str(&authority[at + 1..]);
            }
            _ => out.push_str(authority),
        }
        rest = &after_marker[authority_end..];
    }
    out.push_str(rest);
    out
}

fn redact_tokens(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut i = 0;
    let bytes = input.as_bytes();
    while i < input.len() {
        let rest = &input[i..];
        let hit = TOKEN_PREFIXES.iter().find(|p| rest.starts_with(*p));
        if let Some(prefix) = hit {
            let body: usize = rest[prefix.len()..]
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                .map(char::len_utf8)
                .sum();
            let minimum = if *prefix == "AKIA" || *prefix == "ASIA" {
                16
            } else if *prefix == "xoxb-" {
                30
            } else if *prefix == "github_pat_" {
                40
            } else {
                20
            };
            if body >= minimum {
                out.push_str(prefix);
                out.push_str("***");
                i += prefix.len() + body;
                continue;
            }
        }
        // Advance by one full UTF-8 character.
        let ch_len = utf8_len(bytes[i]);
        out.push_str(&input[i..i + ch_len]);
        i += ch_len;
    }
    out
}

fn utf8_len(first: u8) -> usize {
    match first {
        0x00..=0x7F => 1,
        0xC0..=0xDF => 2,
        0xE0..=0xEF => 3,
        _ => 4,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn redacts_url_userinfo() {
        assert_eq!(
            redact("https://octocat:s3cret@github.com/acme/app.git"),
            "https://***@github.com/acme/app.git"
        );
    }

    #[test]
    fn leaves_plain_urls_alone() {
        assert_eq!(
            redact("https://github.com/acme/app.git"),
            "https://github.com/acme/app.git"
        );
        assert_eq!(
            redact("git@github.com:acme/app.git"),
            "git@github.com:acme/app.git"
        );
    }

    #[test]
    fn redacts_token_shapes() {
        let token = "ghp_abcdefghijklmnopqrstuvwxyz0123456789";
        assert_eq!(redact(&format!("token={token}")), "token=ghp_***");
        assert_eq!(redact("aws=AKIA1234567890ABCDEF"), "aws=AKIA***");
        assert_eq!(
            redact("slack=xoxb-abcdefghijklmnopqrstuvwxyz123456"),
            "slack=xoxb-***"
        );
    }

    #[test]
    fn keeps_short_or_non_token_text() {
        assert_eq!(redact("ghp_short"), "ghp_short");
        assert_eq!(redact("héllo wörld"), "héllo wörld");
    }
}
