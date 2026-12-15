//! Property-based tests for code that handles untrusted text: the diff parser,
//! path unquoting, and redaction. Each property must hold for every input.

use proptest::prelude::*;
use rama_core::diff::{parse_unified, unquote_path};
use rama_core::redact::redact;

proptest! {
    #![proptest_config(ProptestConfig::with_cases(512))]

    /// Arbitrary text never panics the diff parser.
    #[test]
    fn diff_parser_never_panics(input in ".*") {
        let _ = parse_unified(&input);
    }

    /// Diff-shaped noise (headers, hunks, random line prefixes) never panics either.
    #[test]
    fn diff_parser_survives_structured_noise(
        lines in proptest::collection::vec(
            prop_oneof![
                Just("diff --git a/x b/x".to_string()),
                Just("--- a/x".to_string()),
                Just("+++ b/x".to_string()),
                "@@ -[0-9]{0,4}(,[0-9]{0,4})? \\+[0-9]{0,4}(,[0-9]{0,4})? @@.*",
                "[ +\\-\\\\][^\n]{0,30}",
                ".{0,40}",
            ],
            0..40,
        )
    ) {
        let text = lines.join("\n");
        let parsed = parse_unified(&text);
        for file in &parsed {
            for hunk in &file.hunks {
                prop_assert!(hunk.additions as usize <= hunk.lines.len());
            }
        }
    }

    /// Unquoting never panics on arbitrary input.
    #[test]
    fn unquote_never_panics(input in ".*") {
        let _ = unquote_path(&input);
    }

    /// A GitHub-style token embedded anywhere in text is never returned by redact().
    #[test]
    fn redact_removes_token_shapes(
        prefix in "[a-zA-Z0-9 :=._/-]{0,30}",
        suffix in "[a-zA-Z0-9 :=._/-]{0,30}",
        body in "[A-Za-z0-9]{36}",
        kind in prop_oneof![Just("ghp_"), Just("gho_"), Just("github_pat_")],
    ) {
        let token = format!("{kind}{body}");
        let input = format!("{prefix} {token} {suffix}");
        let out = redact(&input);
        prop_assert!(!out.contains(&body), "token body leaked: {out}");
    }

    /// Credentials in URL userinfo are never returned.
    #[test]
    fn redact_removes_url_passwords(
        user in "[a-z]{1,10}",
        secret in "[A-Za-z0-9]{12,30}",
        host in "[a-z]{3,10}\\.[a-z]{2,4}",
    ) {
        let input = format!("fatal: unable to access 'https://{user}:{secret}@{host}/repo.git/'");
        let out = redact(&input);
        prop_assert!(!out.contains(&secret), "password leaked: {out}");
    }
}
