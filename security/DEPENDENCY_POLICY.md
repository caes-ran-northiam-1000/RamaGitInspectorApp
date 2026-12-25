# Dependency, license and SBOM policy

Rama uses two complementary dependency-policy checks:

- `cargo audit` checks the Rust dependency lockfile against published RustSec advisories.
- `cargo deny check` checks Rust advisories, yanked/unmaintained/unsound packages, license identifiers, dependency-version policy and allowed package sources.

The committed `deny.toml` is the Rust policy. New crates should use an SPDX license expression from the allow-list and should come from crates.io. Wildcard version requirements are denied; duplicate versions are reported for review. Private unpublished workspace crates are not treated as distributable third-party components.

## npm policy

`security/npm-license-policy.json` is the allow-list for npm package license expressions. The check consumes the generated CycloneDX npm BOM and accepts standard SPDX expressions only when every mandatory license term is allowed. For an `OR` expression, at least one permitted choice is enough; for an `AND` expression, all terms must be permitted. `WITH` exceptions are checked as an exact SPDX license/exception pair.

Missing or malformed license metadata fails closed. CC BY 4.0 is explicitly permitted for the Can I Use compatibility dataset and its attribution is recorded in `THIRD_PARTY_NOTICES.md`. An exception must be keyed by the exact package PURL (preferred) or `name@version`, and must include both:

- `license`: the reviewed SPDX expression
- `reason`: a concise, documented explanation of why the exception is acceptable

Do not add broad wildcard exceptions. Review changes to the allow-list and exceptions as supply-chain policy changes, not routine dependency updates.

## SBOM generation

Run:

```bash
npm ci
npm run sbom:generate
```

The generator runs the pinned `cargo-cyclonedx 0.5.10` separately against `crates/rama-core/Cargo.toml` and `src-tauri/Cargo.toml`, uses `--override-filename` values ending in `.cdx` (the tool appends the JSON format extension), and validates the manifest-adjacent output files before CI uploads them. The script removes stale generator outputs before each run so a failed generation cannot reuse an old BOM. It creates:

- `dist-sbom/npm.cdx.json`
- `dist-sbom/rust/rama-core.cdx.json`
- `dist-sbom/rust/rama-git-inspector.cdx.json`

All are CycloneDX 1.5 JSON documents. The Rust generator uses the `.cdx.json` suffix and the npm generator writes the JSON BOM directly. npm license metadata is checked as part of generation. CI uploads the documents as the `rama-supply-chain-sboms` artifact with 90-day retention.

SBOMs describe the dependency inventory at generation time; they are not attestations or guarantees that every component is vulnerability-free. Advisory scans remain separate gates.
