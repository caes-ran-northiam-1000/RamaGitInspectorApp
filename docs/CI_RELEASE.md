# CI and macOS release engineering

## Continuous integration

The CI workflow runs independent frontend, portable Rust engine, Chromium journey and Apple Silicon application jobs. The portable `rama-core` engine is tested on both Ubuntu and Windows; each lane runs formatting, Clippy with warnings denied and the real-Git test suite. The Windows lane disables Git's host-default `core.autocrlf` setting so temporary repository fixtures have deterministic byte-level line endings. The frontend job performs clean `npm ci`, strict TypeScript checking, lint, Vitest, production build and bundle budgets. The Chromium job exercises the frontend with the scripted Tauri bridge. The gated macOS job runs full-workspace formatting, Clippy and Rust tests, the Git CLI performance baseline, and the native Tauri app build after the frontend, both portable-engine lanes and E2E journeys pass.

The dependency security workflow independently audits the complete npm dependency tree and Cargo lockfile on pushes, pull requests, manual dispatch and a weekly schedule. A failing audit must be triaged and fixed; do not silence it by raising the threshold without review.

GitHub OAuth credentials are never configured in CI. The OAuth Client ID is a public desktop-application identifier configured at runtime; CI uses scripted authentication for frontend and integration tests and does not authorize against a real GitHub account. Device Flow, macOS Keychain persistence and the real GitHub HTTPS askpass round-trip require a manual smoke test on a Mac with a dedicated test account and repository.

The app uses OAuth Device Flow for GitHub cloud collaboration. This is not a GitHub App installation flow and does not use a client secret. All repository transport remains local through the Git executable: GitHub HTTPS remotes may use the host-checked Keychain-backed askpass helper, SSH remotes use the user's SSH agent, and other hosts use their configured local credential helper or SSH setup. No GitHub API token is injected into Git URLs or command arguments.

## Local Apple Silicon setup

Use Node.js 22.13 or newer, Rust 1.91 or newer, Git 2.31 or newer and Xcode Command Line Tools. From a checkout of the current topic branch, run:

```sh
nvm install 22
nvm use 22
npm ci
npm run verify:local
npm run build:macos
```

The verification script performs a clean npm install, Rust formatting/Clippy/tests, TypeScript/lint/Vitest/Playwright, frontend build, size budgets and the Git benchmark. The security workflow additionally runs npm and Cargo advisory audits.

## First-run setup

1. Enable GitHub Actions for the repository.
2. Keep `main` as the canonical integration and release branch; develop on topic branches and open pull requests.
3. In GitHub repository Settings, protect `main` and require the frontend, Linux Rust engine, Windows Rust engine, E2E, both security audits and macOS app checks before merging. Workflow files and CODEOWNERS do not themselves enforce branch protection.
4. Enable Device Flow in the OAuth App settings used by the desktop application. Configure its public Client ID in the runtime configuration; do not create or distribute a client secret.
5. Configure Apple signing secrets only when a signed release is ready to be produced.

## Release workflow

Pushing a tag whose version matches `package.json` (for example, `v1.0.0`) starts `.github/workflows/release.yml`. It rebuilds and re-verifies the application on Apple Silicon and creates a **draft** GitHub Release with the archive and its SHA-256 checksum. A maintainer must review the draft and publish it.

The local script `scripts/build-macos.sh` enforces an arm64 host and runs the same quality gates before creating an archive in `dist-release/`.

### Unsigned CI / unsigned local build

With no Apple signing identity configured, the script applies an ad hoc signature and labels the archive `unsigned`. This is suitable for internal testing only; users may need to approve or remove quarantine for locally built apps, and it is not a Developer ID-distributed/notarized release.

### Signed and notarized release

Configure these GitHub Actions secrets:

- `APPLE_SIGNING_IDENTITY`: Developer ID Application identity name or certificate hash.
- `APPLE_CERTIFICATE_P12_BASE64`: base64-encoded Developer ID certificate/private-key PKCS#12 bundle.
- `APPLE_CERTIFICATE_PASSWORD`: password protecting that PKCS#12 bundle.
- `APPLE_ID`: Apple Developer account email.
- `APPLE_PASSWORD`: app-specific password.
- `APPLE_TEAM_ID`: Apple Developer Team ID.

The workflow signs with hardened runtime and timestamp, submits a zipped app bundle to Apple's notary service, staples the returned ticket to the app, validates the ticket and app signature, then packages the signed application. Never store certificate private keys or app-specific passwords in the repository.

The release workflow imports the PKCS#12 certificate into an ephemeral macOS keychain at job runtime, configures codesign access, and removes the temporary keychain and certificate file at the end of the job. Store the base64-encoded certificate and its password only in GitHub Actions secrets; never commit them or print them in logs.

## Artifact integrity

Every ZIP archive has a sibling `.sha256` file. Verify it after download:

```sh
shasum -a 256 -c Rama-Git-Inspector-App-<version>-macos-arm64.zip.sha256
```

## Performance budgets

`npm run check:bundle` enforces JavaScript, CSS and total frontend asset size budgets. `npm run benchmark:git` measures status, history, tracked-file index and diff-stat command times against a temporary 1,200-file / 121-commit repository. The output is an artifact and should be compared over time; it is a Git CLI baseline rather than a full app UI performance test.
