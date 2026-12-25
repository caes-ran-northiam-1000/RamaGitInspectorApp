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

CORE_BOM="crates/rama-core/rama-core.cdx.json"
SHELL_BOM="src-tauri/rama-git-inspector.cdx.json"
rm -f "$CORE_BOM" "$SHELL_BOM"

echo "== Generate rama-core SBOM =="
cargo cyclonedx \
  --manifest-path crates/rama-core/Cargo.toml \
  --format json \
  --spec-version 1.5 \
  --all-features \
  --target all \
  --override-filename rama-core.cdx
if [[ ! -s "$CORE_BOM" ]]; then
  echo "Rust core SBOM was not generated at $CORE_BOM." >&2
  exit 1
fi
cp "$CORE_BOM" "$OUT/rust/rama-core.cdx.json"
rm -f "$CORE_BOM"

echo "== Generate Tauri shell SBOM =="
cargo cyclonedx \
  --manifest-path src-tauri/Cargo.toml \
  --format json \
  --spec-version 1.5 \
  --all-features \
  --target all \
  --override-filename rama-git-inspector.cdx
if [[ ! -s "$SHELL_BOM" ]]; then
  echo "Tauri shell SBOM was not generated at $SHELL_BOM." >&2
  exit 1
fi
cp "$SHELL_BOM" "$OUT/rust/rama-git-inspector.cdx.json"
rm -f "$SHELL_BOM"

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
