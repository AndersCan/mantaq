#!/usr/bin/env node
/**
 * Compare benchmark results of the PR against its base (see bench-vs-main.sh).
 *
 * Input dir layout: <dir>/{base,pr}/<round>/<workload>.json (vitest bench results)
 * and alloc.json ({workload: bytesPerOp}). Takes the best (minimum) value across
 * rounds per side, then fails if the PR is worse than base by more than the limit.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const MAX_SLOWDOWN = Number(process.env.MANTAQ_BENCH_DELTA ?? 0.25);
const MAX_ALLOC_GROWTH = Number(process.env.MANTAQ_BENCH_ALLOC_GROWTH ?? 0.5);
// Small baselines (tens of bytes/op) swing by a whole small object from JIT/GC noise,
// so a percentage alone is meaningless there. Growth must exceed both limits to fail.
const ALLOC_SLACK_BYTES = Number(process.env.MANTAQ_BENCH_ALLOC_SLACK ?? 256);

const [dir, baseRef = "base"]: string[] = process.argv.slice(2);

interface VitestResult {
  latency: { mean: number };
}

function readSide(side: string): { timing: Record<string, number>; alloc: Record<string, number> } {
  const timing: Record<string, number> = {};
  const alloc: Record<string, number> = {};
  for (const round of readdirSync(join(dir, side))) {
    for (const file of readdirSync(join(dir, side, round))) {
      const text = readFileSync(join(dir, side, round, file), "utf8");
      const name = file.replace(/\.json$/, "");
      if (name === "alloc") {
        const bytesByWorkload: Record<string, number> = JSON.parse(text);
        for (const [workload, bytes] of Object.entries(bytesByWorkload)) {
          alloc[workload] = Math.min(alloc[workload] ?? Infinity, bytes);
        }
      } else {
        const result: VitestResult = JSON.parse(text);
        timing[name] = Math.min(timing[name] ?? Infinity, result.latency.mean);
      }
    }
  }
  return { timing, alloc };
}

const base = readSide("base");
const pr = readSide("pr");
const failures = [];

for (const [name, baseMs] of Object.entries(base.timing)) {
  const ratio = pr.timing[name] / baseMs - 1;
  const line = `${name.padEnd(22)} ${(baseMs * 1e6).toFixed(0).padStart(6)}ns -> ${(pr.timing[name] * 1e6).toFixed(0).padStart(6)}ns  ${(ratio * 100).toFixed(1).padStart(6)}%`;
  console.log(line);
  if (ratio > MAX_SLOWDOWN)
    failures.push(
      `${name} is ${(ratio * 100).toFixed(1)}% slower than ${baseRef} (limit ${MAX_SLOWDOWN * 100}%)`,
    );
}
for (const [name, baseBytes] of Object.entries(base.alloc)) {
  const ratio = pr.alloc[name] / baseBytes - 1;
  console.log(
    `${name.padEnd(22)} ${String(baseBytes).padStart(6)}B  -> ${String(pr.alloc[name]).padStart(6)}B   ${(ratio * 100).toFixed(1).padStart(6)}%`,
  );
  const growth = pr.alloc[name] - baseBytes;
  if (ratio > MAX_ALLOC_GROWTH && growth > ALLOC_SLACK_BYTES)
    failures.push(
      `${name} allocates ${(ratio * 100).toFixed(1)}% more than ${baseRef} (limit ${MAX_ALLOC_GROWTH * 100}%)`,
    );
}

if (failures.length > 0) {
  console.error(`\nperf regression vs ${baseRef}:\n  ${failures.join("\n  ")}`);
  process.exit(1);
}
console.log(`\nno perf regression vs ${baseRef}`);
