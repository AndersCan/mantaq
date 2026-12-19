import { compareBench } from "./lib/bench-compare.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const limits = { maxSlowdown: 0.25, maxAllocGrowth: 0.5, allocSlackBytes: 256 };

void test("a workload measured on base but missing from the PR is a failure", () => {
  const base = { timing: { keep: 0.01, gone: 0.01 }, alloc: { keep: 100, gone: 100 } };
  const pr = { timing: { keep: 0.01 }, alloc: { keep: 100 } };
  const { failures } = compareBench(base, { pr, limits, baseRef: "base" });
  assert.equal(failures.length, 2);
  assert.match(failures[0] ?? "", /^gone is missing from the PR/);
  assert.match(failures[1] ?? "", /^gone is missing from the PR/);
});

void test("a missing timing workload is reported as missing, not as NaN", () => {
  const base = { timing: { gone: 0.01 }, alloc: {} };
  const pr = { timing: {}, alloc: {} };
  const { lines } = compareBench(base, { pr, limits, baseRef: "base" });
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0] ?? "", /NaN/);
});

void test("a workload present on both sides within the limits passes", () => {
  const base = { timing: { keep: 0.01 }, alloc: { keep: 100 } };
  const pr = { timing: { keep: 0.011 }, alloc: { keep: 110 } };
  const result = compareBench(base, { pr, limits, baseRef: "base" });
  assert.deepEqual(result.failures, []);
  assert.equal(result.lines.length, 2);
});

void test("a timing slowdown beyond the limit fails", () => {
  const base = { timing: { keep: 0.01 }, alloc: {} };
  const pr = { timing: { keep: 0.02 }, alloc: {} };
  const { failures } = compareBench(base, { pr, limits, baseRef: "base" });
  assert.equal(failures.length, 1);
  assert.match(failures[0] ?? "", /keep is 100.0% slower than base/);
});

void test("allocation growth under the slack bytes does not fail", () => {
  const base = { timing: {}, alloc: { keep: 10 } };
  const pr = { timing: {}, alloc: { keep: 100 } };
  assert.deepEqual(compareBench(base, { pr, limits, baseRef: "base" }).failures, []);
});
