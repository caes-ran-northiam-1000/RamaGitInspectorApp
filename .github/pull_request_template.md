## Summary

<!-- What changed and why? -->

## Implementation details

<!-- Describe important architectural, data-flow or compatibility decisions. -->

## Safety and security

- [ ] No credentials, tokens or private repository data were added to source, logs or fixtures.
- [ ] Git operations use argument arrays and the local credential helper / SSH agent.
- [ ] Destructive operations preserve recovery paths or explain why no backup is needed.
- [ ] GitHub collaboration uses local GitHub CLI authentication; no app registration is introduced.

## Verification

- [ ] `npm ci`
- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run e2e`
- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `cargo test --workspace --all-targets`

<!-- Link CI runs and summarize actual results. -->
