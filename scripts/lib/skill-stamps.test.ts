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

void test("a stamp wrapped onto the line after 'Written against' is checked", () => {
  assert.deepEqual(checkStamps("**Written against:**\n`@mantaq/core` 0.5\n", { versions }), {
    isStamped: true,
    problems: [{ line: 2, message: "@mantaq/core stamped 0.5, workspace has 0.12.3" }],
  });
});

void test("a stamp with a colon before its version is checked", () => {
  assert.deepEqual(checkStamps("Written against: `@mantaq/core`: 0.11\n", { versions }).problems, [
    { line: 1, message: "@mantaq/core stamped 0.11, workspace has 0.12.3" },
  ]);
});

void test("a stamp region ends at a blank line, a heading or a list item", () => {
  for (const after of ["", "# Next", "- `@mantaq/core` 0.1"]) {
    const source = ["**Written against:** `@mantaq/core` 0.12", after, "`@mantaq/core` 0.1"].join(
      "\n",
    );
    assert.deepEqual(checkStamps(source, { versions }).problems, []);
  }
});

void test("a lone CR ends a line, so a stale version on the next line is reported at its own line", () => {
  const source = "Intro\rWritten against: `@mantaq/core`\r`0.10`";
  const { isStamped, problems } = checkStamps(source, { versions });
  assert.equal(isStamped, true);
  assert.deepEqual(
    problems.map(({ line }) => line),
    [2],
  );
});

void test("a stale version in backticks or on the next line is reported at its package's line", () => {
  const stale = [
    "Written against: `@mantaq/core` `0.10`",
    "Written against: `@mantaq/core`: `0.10`",
    "Written against: `@mantaq/core`\n0.10",
    "Written against: `@mantaq/core`\r\n`0.10`",
  ];
  for (const source of stale) {
    const { isStamped, problems } = checkStamps(source, { versions });
    assert.equal(isStamped, true);
    assert.deepEqual(
      problems.map(({ line }) => line),
      [1],
    );
    assert.match(problems[0].message, /^@mantaq\/core stamped 0\.10, /);
  }
});

void test("a stamp naming a subpath package is checked against its package", () => {
  assert.deepEqual(
    checkStamps("Written against: `@mantaq/viz/html` 0.46.", { versions }).problems,
    [],
  );
  assert.deepEqual(checkStamps("Written against: `@mantaq/viz/html` 0.4.", { versions }).problems, [
    { line: 1, message: "@mantaq/viz/html stamped 0.4, workspace has 0.46.0" },
  ]);
  assert.deepEqual(checkStamps("Written against: `@mantaq/nope/x` 9.9.", { versions }).problems, [
    { line: 1, message: "@mantaq/nope/x is not a published workspace package" },
  ]);
});

void test("a version with a range mark or a V is checked like the bare version", () => {
  for (const mark of ["~", "^", ">", "=", "<", ">=", ">= ", "V", "v"]) {
    function stamp(version: string) {
      return `Written against: \`@mantaq/core\` ${mark}${version}.`;
    }
    assert.deepEqual(checkStamps(stamp("0.11"), { versions }), {
      isStamped: true,
      problems: [{ line: 1, message: "@mantaq/core stamped 0.11, workspace has 0.12.3" }],
    });
    assert.deepEqual(checkStamps(stamp("0.12"), { versions }).problems, []);
  }
});
