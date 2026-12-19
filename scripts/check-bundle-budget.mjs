import { readdir, stat } from "node:fs/promises";
import path from "node:path";

const root = path.resolve("dist");
const assets = path.join(root, "assets");
const files = (await readdir(assets)).map((name) => path.join(assets, name));
const measured = await Promise.all(files.map(async (file) => ({
  file: path.basename(file),
  bytes: (await stat(file)).size,
})));
const jsBytes = measured.filter((file) => file.file.endsWith(".js")).reduce((sum, file) => sum + file.bytes, 0);
const cssBytes = measured.filter((file) => file.file.endsWith(".css")).reduce((sum, file) => sum + file.bytes, 0);
const totalBytes = measured.reduce((sum, file) => sum + file.bytes, 0);
const report = {
  javascript_bytes: jsBytes,
  css_bytes: cssBytes,
  asset_bytes: totalBytes,
  javascript_budget_bytes: 2 * 1024 * 1024,
  css_budget_bytes: 512 * 1024,
  assets_budget_bytes: 3 * 1024 * 1024,
  files: measured.sort((a, b) => b.bytes - a.bytes),
};
console.log(JSON.stringify(report, null, 2));
if (jsBytes > report.javascript_budget_bytes ||
    cssBytes > report.css_budget_bytes ||
    totalBytes > report.assets_budget_bytes) {
  console.error("Production bundle exceeds its documented size budget.");
  process.exitCode = 1;
}
