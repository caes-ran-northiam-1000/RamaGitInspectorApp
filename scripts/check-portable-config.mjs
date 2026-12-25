import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const configPath = resolve("src-tauri/.cargo/config.toml");
const config = readFileSync(configPath, "utf8");
const absoluteTargetDir = /^\s*target-dir\s*=\s*["'](?:\/|[A-Za-z]:\\\\)/m;
const developerHome = /(?:\/Users\/[^/\s"'\\]+|\/home\/[^/\s"'\\]+|[A-Za-z]:\\\\Users\\\\[^\s"'\\]+)/i;

const problems = [];
if (absoluteTargetDir.test(config)) {
  problems.push("Cargo target-dir must not be an absolute path.");
}
if (developerHome.test(config)) {
  problems.push("Cargo configuration must not reference a developer home directory.");
}

if (problems.length) {
  for (const problem of problems) console.error(`[portable-config] ${problem}`);
  process.exitCode = 1;
} else {
  console.log("[portable-config] Cargo configuration contains no machine-specific paths.");
}
