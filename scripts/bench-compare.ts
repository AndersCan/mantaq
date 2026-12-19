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
import { type BenchSide, compareBench } from "./lib/bench-compare.ts";

const MAX_SLOWDOWN = Number(process.env.MANTAQ_BENCH_DELTA ?? 0.25);
const MAX_ALLOC_GROWTH = Number(process.env.MANTAQ_BENCH_ALLOC_GROWTH ?? 0.5);
// Small baselines (tens of bytes/op) swing by a whole small object from JIT/GC noise,
// so a percentage alone is meaningless there. Growth must exceed both limits to fail.
const ALLOC_SLACK_BYTES = Number(process.env.MANTAQ_BENCH_ALLOC_SLACK ?? 256);

const [dir, baseRef = "base"]: string[] = process.argv.slice(2);

interface VitestResult {
  latency: { mean: number };
}

function readSide(side: string): BenchSide {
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

function main(): void {
  const comparison = compareBench(readSide("base"), {
    pr: readSide("pr"),
    limits: {
      maxSlowdown: MAX_SLOWDOWN,
      maxAllocGrowth: MAX_ALLOC_GROWTH,
      allocSlackBytes: ALLOC_SLACK_BYTES,
    },
    baseRef,
  });
  for (const line of comparison.lines) console.log(line);
  const failures = comparison.failures;

  if (failures.length > 0) {
    const details = failures.join("\n  ");
    console.error(`\nperf regression vs ${baseRef}:\n  ${details}`);
    process.exit(1);
  }
  console.log(`\nno perf regression vs ${baseRef}`);
}

main();
