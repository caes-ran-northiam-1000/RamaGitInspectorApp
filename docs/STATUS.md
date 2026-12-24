# Implementation status

## Current branch snapshot — December 25, 2026

The active development branch is `1000`; the canonical integration/release branch is `main`. The master UI redesign is being delivered on `1000` only. No Rust engine rewrite or changes to `main` are part of this pass.

The redesigned frontend now has a canonical Overview, Changes, History, Compare, Git Management, GitHub, Insights, Recovery and Activity Journal navigation model. The complete screen map and interaction/safety boundaries are documented in [MASTER_UI_REDESIGN.md](MASTER_UI_REDESIGN.md).

### Master UI redesign verification

- TypeScript typecheck and ESLint completed successfully on the latest reviewed UI candidate.
- The first unit/accessibility run exposed one test issue: the navigation test held a fixed component prop after changing the workspace store. The production app receives the changed mode from its parent; the test has been corrected to rerender with the new mode.
- The previous CI run for the pre-test-fix candidate did not complete the full verification matrix. A fresh CI run is required for the current branch head.
- Dependency audits passed on a nearby candidate; the audit is re-triggered on subsequent pushes.
- Do not treat the redesign as release-accepted until the current-head frontend unit/accessibility tests, production build, Chromium E2E, Linux/Windows Rust jobs and Apple Silicon app-bundle job have completed.

The Playwright suite uses a scripted Tauri backend. It checks UI-to-command wiring but does not replace live GitHub OAuth/Keychain writes or a native macOS app smoke test. Those remain maintainer smoke tests against a disposable repository.

## Historical Wave 1/2 verification baseline

At commit `4ebe34942910173d6796abb9e83ea01c3373a16e`:
- Frontend typecheck, lint, unit/accessibility tests, production build and bundle budgets passed.
- All Chromium Playwright journeys passed, including new journeys for PR reviews, Actions dispatch/rerun/cancel, worktree tasks, quality findings, bisect and base-stage conflict resolution.
- Linux and Windows portable-engine formatting, Clippy and real-Git test suites passed. Tests cover bisect lifecycle, worktree task persistence and lifecycle, shared linked-worktree locking, base/ours/theirs conflict handling, modify/delete resolution and add/add base deletion.
- npm and Cargo dependency security audits passed (audit run `51620742122`).

Branch protection remains disabled on both refs in the inspected repository settings. Signed/notarized distribution and updater configuration still require maintainer-controlled Apple credentials and update signing material.

