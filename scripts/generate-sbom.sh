#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

OUT="dist-sbom"
mkdir -p "$OUT/rust"

echo "== Generate npm CycloneDX SBOM =="
npm sbom --sbom-format cyclonedx > "$OUT/npm.cdx.json"
node scripts/check-npm-sbom-licenses.mjs "$OUT/npm.cdx.json"

echo "== Generate Rust workspace CycloneDX SBOMs =="
if ! command -v cargo-cyclonedx >/dev/null 2>&1; then
  cargo install --locked --version 0.5.10 cargo-cyclonedx
fi
cargo cyclonedx --format json --spec-version 1.7 --all-features --target all

for crate in rama-core rama-git-inspector; do
  case "$crate" in
    rama-core) source="crates/rama-core/bom.cdx.json" ;;
    rama-git-inspector) source="src-tauri/bom.cdx.json" ;;
  esac
  test -s "$source"
  cp "$source" "$OUT/rust/$crate.cdx.json"
  rm -f "$source"
done

echo "== Validate generated SBOM files =="
node --input-type=module - "$OUT" <<'NODE'
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
const required = [
  join(root, "npm.cdx.json"),
  join(root, "rust", "rama-core.cdx.json"),
  join(root, "rust", "rama-git-inspector.cdx.json"),
];
for (const path of required) {
  if (!statSync(path).size) throw new Error(`SBOM is empty: ${path}`);
  const bom = JSON.parse(readFileSync(path, "utf8"));
  if (bom.bomFormat !== "CycloneDX") throw new Error(`Invalid CycloneDX document: ${path}`);
}
console.log("All three CycloneDX SBOM documents are valid and non-empty.");
NODE
