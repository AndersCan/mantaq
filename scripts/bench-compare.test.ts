import { bestPerWorkload, compareBench } from "./lib/bench-compare.ts";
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

void test("a non-finite PR value is recorded per side, workload and round", () => {
  const samples = [
    { workload: "keep", round: "1", value: 0.01 },
    { workload: "keep", round: "2", value: "n/a" },
    { workload: "keep", round: "3", value: Number.NaN },
    { workload: "gone", round: "1", value: undefined },
  ];
  const { best, problems } = bestPerWorkload(samples, { side: "pr", kind: "timing" });
  assert.equal(best.keep, 0.01);
  assert.equal(best.gone, undefined);
  assert.equal(problems.length, 3);
  assert.match(problems[0] ?? "", /^pr keep round 2: /);
  assert.match(problems[1] ?? "", /^pr keep round 3: /);
  assert.match(problems[2] ?? "", /^pr gone round 1: /);
});

void test("a recorded PR problem fails the gate", () => {
  const base = { timing: { keep: 0.01 }, alloc: {} };
  const problem = "pr keep round 2: timing is not a finite number (null)";
  const pr = { timing: { keep: 0.01 }, alloc: {}, problems: [problem] };
  const { failures } = compareBench(base, { pr, limits, baseRef: "base" });
  assert.ok(failures.includes(problem), failures.join("\n"));
});

void test("a zero mean is no measurement, but zero allocated bytes are", () => {
  const samples = [{ workload: "keep", round: "1", value: 0 }];
  assert.deepEqual(bestPerWorkload(samples, { side: "base", kind: "timing" }), {
    best: {},
    problems: ["base keep round 1: timing is 0, not a measurement"],
  });
  assert.deepEqual(bestPerWorkload(samples, { side: "base", kind: "alloc" }), {
    best: { keep: 0 },
    problems: [],
  });
});

void test("an empty base side fails: nothing was measured to compare against", () => {
  const base = { timing: {}, alloc: {} };
  const pr = { timing: { keep: 0.01 }, alloc: {} };
  const { failures } = compareBench(base, { pr, limits, baseRef: "base" });
  assert.match(failures[0] ?? "", /^no workloads measured on base/);
});

void test("a workload the base bench defines but the PR does not measure fails", () => {
  const base = { timing: { keep: 0.01 }, alloc: {} };
  const pr = { timing: { keep: 0.01 }, alloc: {} };
  const options = { pr, limits, baseRef: "base", baseWorkloads: ["keep", "gone"] };
  assert.deepEqual(compareBench(base, options).failures, [
    "gone is missing from the PR (measured on base)",
  ]);
});

void test("a base workload missing from the PR is reported once", () => {
  const base = { timing: { gone: 0.01 }, alloc: {} };
  const pr = { timing: {}, alloc: {} };
  const options = { pr, limits, baseRef: "base", baseWorkloads: ["gone"] };
  assert.equal(compareBench(base, options).failures.length, 1);
});
