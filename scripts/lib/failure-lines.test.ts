import { firstLine, guardedFailures } from "./failure-lines.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

void test("the first line of a multi-line error is the only text kept", () => {
  const error = new Error("locator.waitFor: Timeout 10000ms exceeded.\nCall log:\n  - waiting");
  assert.equal(firstLine(error), "Error: locator.waitFor: Timeout 10000ms exceeded.");
});

void test("a check that throws becomes one failure line", async () => {
  const lines = await guardedFailures({
    name: "toolbar",
    check: () => Promise.reject(new Error("waiting for locator\nCall log:\n  - waiting")),
  });
  assert.deepEqual(lines, ["toolbar: Error: waiting for locator"]);
});

void test("a check that passes keeps its own failure lines", async () => {
  const lines = await guardedFailures({
    name: "walk",
    check: () => Promise.resolve(["walk: the arrow is missing"]),
  });
  assert.deepEqual(lines, ["walk: the arrow is missing"]);
});

void test("failures collected before a throwing check still print after it", async () => {
  const failures = ["pool: the run does not open live"];
  failures.push(
    ...(await guardedFailures({
      name: "toolbar",
      check: () => Promise.reject(new Error("boom\ndetails")),
    })),
  );
  failures.push(...(await guardedFailures({ name: "walk", check: () => Promise.resolve([]) })));
  assert.deepEqual(failures, ["pool: the run does not open live", "toolbar: Error: boom"]);
});
