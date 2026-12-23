import { checkStamps } from "./skill-stamps.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const versions = new Map([
  ["@mantaq/core", "0.12.3"],
  ["@mantaq/viz", "0.46.0"],
]);

void test("stamps with the workspace's major.minor pass, with or without backticks", () => {
  for (const line of [
    "**Written against:** `@mantaq/core` 0.12, `@mantaq/viz` 0.46.",
    "Written against: @mantaq/core 0.12, @mantaq/viz@0.46.0",
  ]) {
    assert.deepEqual(checkStamps(line, { versions }), { isStamped: true, problems: [] });
  }
});

void test("a stale stamp is reported, with or without backticks", () => {
  const source = "# Skill\n\n**Written against:** @mantaq/core 0.11, `@mantaq/viz` 0.4.";
  assert.deepEqual(checkStamps(source, { versions }).problems, [
    { line: 3, message: "@mantaq/core stamped 0.11, workspace has 0.12.3" },
    { line: 3, message: "@mantaq/viz stamped 0.4, workspace has 0.46.0" },
  ]);
});

void test("a package without a version, and an unknown package, are reported", () => {
  assert.deepEqual(
    checkStamps("Written against `@mantaq/core` `@mantaq/nope` 1.0.", { versions }),
    {
      isStamped: true,
      problems: [
        { line: 1, message: "@mantaq/core has no version, workspace has 0.12.3" },
        { line: 1, message: "@mantaq/nope is not a published workspace package" },
      ],
    },
  );
});

void test("a line without a version is not a stamp", () => {
  for (const line of [
    'Read `node_modules/@mantaq/*/package.json`. If they differ from "Written against", stop.',
    "This page is written against the `@mantaq/core` API.",
  ]) {
    assert.deepEqual(checkStamps(line, { versions }), { isStamped: false, problems: [] });
  }
});
