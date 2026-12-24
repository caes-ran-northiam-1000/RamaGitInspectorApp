## Summary

<!-- What changed and why? -->

## Implementation details

<!-- Describe important architectural, data-flow or compatibility decisions. -->

## Safety and security

- [ ] No credentials, tokens or private repository data were added to source, logs or fixtures.
- [ ] Git commands use argument arrays; remote transport runs through the local Git executable.
- [ ] GitHub HTTPS askpass is host-checked and retrieves credentials from Keychain only; SSH and other hosts retain their local authentication paths.
- [ ] GitHub cloud collaboration uses the Rust OAuth Device Flow service; raw access/refresh tokens never enter React state, browser storage, Git config, command arguments or logs.
- [ ] Destructive operations preserve recovery paths or explain why no backup is needed.

## Verification

- [ ] `npm ci`
- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm test`
- [ ] `npm run e2e`
- [ ] `npm audit --audit-level=low`
- [ ] `cargo fmt --all -- --check`
- [ ] `cargo clippy --workspace --all-targets -- -D warnings`
- [ ] `cargo test --workspace --all-targets`
- [ ] `cargo audit`
- [ ] Native macOS build / bundle verification when Rust, Tauri, capabilities or platform packaging changes.

<!-- Link CI runs and summarize actual results. Do not mark checks complete based on mocked coverage alone. -->
