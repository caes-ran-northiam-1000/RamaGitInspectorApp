# CI and macOS release engineering

## Continuous integration

`.github/workflows/ci.yml` runs on pushes and pull requests targeting `caes` or `main`. It uses GitHub's `macos-26` standard hosted runner and asserts `uname -m` is `arm64`. The dependency audit runs separately on `ubuntu-latest` because it needs no Apple-specific toolchain. Rust compilation is limited to two concurrent jobs to keep memory pressure predictable on the standard M1 runner. It normalizes Rust formatting, refreshes the npm lockfile from the manifest, then runs Rust formatting verification, Clippy and workspace tests; TypeScript checks and lint; Vitest; Playwright; the production frontend build; asset budgets; a reproducible Git CLI benchmark; and a Tauri macOS app-bundle build. On direct pushes to a repository-owned target branch, any formatter/lockfile normalization is committed before the remaining gates execute. The unsigned app archive and benchmark JSON are uploaded as a short-lived artifact.

`.github/workflows/security.yml` audits the complete npm dependency tree (including development and test tooling) and runs Cargo advisory scanning as an independent job on pushes, pull requests, manual dispatch, and a weekly schedule.

The workflow's `RAMA_GITHUB_CLIENT_ID` is an optional repository variable. If it is absent, local Git functionality still builds and tests; GitHub device-flow sign-in reports that it is not configured.

## Local Apple Silicon setup

Use Node.js 22.12 or newer, the stable Rust toolchain, Git 2.31 or newer, and Xcode Command Line Tools. From a checkout of `caes`, run:

```sh
git switch caes
git pull --ff-only origin caes
nvm install 22
nvm use 22
npm run doctor:macos
npm run verify:local
npm run build:macos
```

The verification script performs a clean `npm ci`, Rust formatting/Clippy/tests, TypeScript/lint/Vitest/Playwright, frontend build, size budgets and the Git benchmark. The build script then creates and verifies the Apple Silicon app archive. See the repository README for the shorter development run path.

## First-run setup

1. Enable GitHub Actions for the repository.
2. Confirm the default branch and `caes` branch are the intended CI targets.
3. Configure repository variable `RAMA_GITHUB_CLIENT_ID` only after creating and configuring the GitHub App described in [GITHUB_APP_SETUP.md](GITHUB_APP_SETUP.md).
4. Review the first CI and security-audit runs. A failing audit should be triaged, not silenced by raising the threshold without review.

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

The release workflow imports the PKCS#12 certificate into an ephemeral macOS keychain at job runtime, configures codesign access, and removes the temporary keychain and certificate file at the end of the job. Store the base64-encoded certificate and its password only in GitHub Actions secrets; never commit them or print them in logs. The certificate must contain a valid Developer ID Application identity, and `APPLE_SIGNING_IDENTITY` must match the identity name shown by `security find-identity`.

## Artifact integrity

Every ZIP archive has a sibling `.sha256` file. Verify it after download:

```sh
shasum -a 256 -c Rama-Git-Inspector-App-<version>-macos-arm64-<signed|unsigned>.zip.sha256
```

## Performance budgets

`npm run check:bundle` enforces JavaScript, CSS and total frontend asset size budgets. `npm run benchmark:git` measures status, history, tracked-file index and diff-stat command times against a temporary 1,200-file / 121-commit repository. The output is an artifact and should be compared over time; it is a Git CLI baseline rather than a full app UI performance test.
