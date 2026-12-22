import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";

const root = mkdtempSync(path.join(os.tmpdir(), "rama-git-benchmark-"));
const git = (args) => execFileSync("git", args, {
  cwd: root,
  encoding: "utf8",
  stdio: ["ignore", "pipe", "pipe"],
});
const measure = (args, count = 7) => {
  const samples = [];
  for (let i = 0; i < count; i += 1) {
    const start = performance.now();
    git(args);
    samples.push(Number((performance.now() - start).toFixed(2)));
  }
  const ordered = [...samples].sort((a, b) => a - b);
  return {
    median_ms: ordered[Math.floor(ordered.length / 2)],
    max_ms: Math.max(...samples),
    samples_ms: samples,
  };
};

try {
  git(["init", "--quiet", "--initial-branch=main"]);
  git(["config", "user.name", "Rama Benchmark"]);
  git(["config", "user.email", "benchmark@example.invalid"]);
  mkdirSync(path.join(root, "src"), { recursive: true });
  for (let i = 0; i < 1200; i += 1) {
    writeFileSync(
      path.join(root, "src", `file-${String(i).padStart(4, "0")}.ts`),
      `export const value${i} = ${i};\n`,
    );
  }
  git(["add", "."]);
  git(["commit", "--quiet", "-m", "Synthetic repository baseline"]);
  for (let i = 0; i < 120; i += 1) {
    const file = path.join(root, "src", `file-${String(i % 40).padStart(4, "0")}.ts`);
    writeFileSync(file, `export const value${i % 40} = ${i + 1}; // revision ${i}\n`);
    git(["add", path.relative(root, file)]);
    git(["commit", "--quiet", "-m", `Synthetic change ${i}`]);
  }
  const report = {
    fixture: { tracked_files: 1200, commits: 121 },
    measurements: {
      status: measure(["status", "--porcelain=v2", "-z"]),
      history_500: measure(["log", "--format=%H", "-n", "500"]),
      tracked_file_index: measure(["ls-files", "-z"]),
      diff_stat: measure(["diff", "--stat", "HEAD~1", "HEAD"]),
    },
    note: "Git CLI baseline for the process model used by Rama's Rust engine; this is not a complete Tauri UI latency benchmark.",
  };
  const serialized = JSON.stringify(report, null, 2);
  console.log(serialized);
  const output = process.env.BENCHMARK_OUTPUT ?? "performance-results/git-benchmark.json";
  mkdirSync(path.dirname(path.resolve(output)), { recursive: true });
  writeFileSync(output, serialized + "\n");

  const limits = { status: 2500, history_500: 2500, tracked_file_index: 2500, diff_stat: 2500 };
  const exceeded = Object.entries(limits).filter(([key, limit]) => report.measurements[key].median_ms > limit);
  if (exceeded.length && process.env.BENCHMARK_ENFORCE === "1") {
    console.error("Git CLI benchmark exceeded a median performance budget:", exceeded);
    process.exitCode = 1;
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
