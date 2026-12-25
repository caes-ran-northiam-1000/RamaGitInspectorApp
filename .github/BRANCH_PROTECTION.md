# Required branch protection for Rama

This file documents the repository settings that must be configured in GitHub. Committing this file does **not** activate GitHub branch protection or rulesets.

## Apply a repository ruleset

In **Settings → Rules → Rulesets**, create an active branch ruleset targeting both `main` and `1000`:

- Require a pull request before merging.
- Require the **Continuous integration** workflow to pass.
- Require the **Dependency security audit** workflow to pass.
- Require the latest push to be approved where a second reviewer is available.
- Require conversation resolution.
- Block force pushes and branch deletion.
- Do not allow bypass actors for routine development.
- Keep repository administrators subject to the rules unless an explicit emergency procedure is being used.

## Required checks

Use the actual check names emitted by the current CI run. The current workflow includes:

- Frontend — types, lint, tests and build
- Portable Rust engine — Linux
- Portable Rust engine — Windows
- Frontend journeys — Chromium
- Apple Silicon — workspace verification and app bundle
- Audit all npm dependencies
- Audit Rust dependencies

The aggregate workflow conclusion is the merge gate; do not configure a check name that GitHub does not report.

## Development workflow

- `main` is the stable integration/release branch.
- `1000` is the active development branch while this programme is in progress.
- Feature branches should be short-lived and merged through pull requests.
- Never force-push either protected branch.
- Keep the branch protection state and required checks in the implementation status document.

## Verification

After enabling the ruleset, verify **Settings → Rules → Rulesets** and open a test pull request. Confirm a failed required check prevents merging and a direct push is rejected. The connected GitHub integration used for the Rama source audit exposes branch/ruleset reads but not the ruleset mutation endpoint, so the ruleset activation must be completed in GitHub Settings by an administrator.
