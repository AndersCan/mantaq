import assert from "node:assert/strict";
import { test } from "node:test";
import {
  extractBumpNames,
  findBumpProblems,
  findMajorBumps,
  findUnknownNames,
} from "./lib/bump-files.ts";

const known = new Set(["@mantaq/test", "@mantaq/core"]);

void test("extracts quoted and unquoted names, skips reserved keys and body", () => {
  const source =
    "---\n\"@mantaq/core\": minor\n'@mantaq/test': patch\nfoo: none\n$changelog: false\n---\n\nbar: baz\n";
  assert.deepEqual(extractBumpNames(source), ["@mantaq/core", "@mantaq/test", "foo"]);
});

void test("returns names that are not workspace packages", () => {
  const source = '---\n"@mantaq/testkit": patch\n"@mantaq/core": patch\n---\n\nfix\n';
  assert.deepEqual(findUnknownNames({ source, known }), ["@mantaq/testkit"]);
});

void test("returns nothing for empty or missing frontmatter", () => {
  assert.deepEqual(findUnknownNames({ source: "---\n---\n", known }), []);
  assert.deepEqual(findUnknownNames({ source: "no frontmatter", known }), []);
});

void test("ignores a horizontal rule in the body after empty frontmatter", () => {
  assert.deepEqual(extractBumpNames("---\n---\n\nNote: x\n\n---\n"), []);
});

void test("flags major bumps, quoted or not, and nothing else", () => {
  const source =
    '---\n"@mantaq/core": major\n\'@mantaq/test\': "major"\n"@mantaq/viz": minor\n---\n\nmajor rewrite\n';
  assert.deepEqual(findMajorBumps(source), ["@mantaq/core", "@mantaq/test"]);
  assert.deepEqual(findMajorBumps('---\n"@mantaq/core": patch\n---\n'), []);
});

void test("reads a closing fence with trailing whitespace", () => {
  assert.deepEqual(findMajorBumps('---\n"@mantaq/core": major\n--- \n\nbreaking\n'), [
    "@mantaq/core",
  ]);
  assert.deepEqual(extractBumpNames('---\n"@mantaq/core": minor\n---\t\n\nfeature\n'), [
    "@mantaq/core",
  ]);
});

void test("a bump file bumpy cannot read is a problem, not an empty list", () => {
  const problems = findBumpProblems('--- \n"@mantaq/core": minor\n---\n', "fix.md");
  assert.equal(problems.length, 1);
  assert.match(problems[0], /no valid frontmatter/);
});

void test("a byte order mark before the opening fence is a problem", () => {
  assert.equal(findBumpProblems('﻿---\n"@mantaq/core": patch\n---\n', "fix.md").length, 1);
});

void test("an unknown level is a problem, so MAJOR cannot slip past the major check", () => {
  assert.equal(findBumpProblems('---\n"@mantaq/core": MAJOR\n---\n', "big.md").length, 1);
});

void test("reads an indented key and a closing fence with leading spaces", () => {
  assert.deepEqual(findMajorBumps('---\n  "@mantaq/core": major\n---\n'), ["@mantaq/core"]);
  assert.deepEqual(findMajorBumps('---\n"@mantaq/core": major\n  ---\n\nbreaking\n'), [
    "@mantaq/core",
  ]);
});

void test("reads the bump of a nested bump and cascade form", () => {
  assert.deepEqual(findMajorBumps('---\n"@mantaq/core":\n  bump: major\n---\n'), ["@mantaq/core"]);
});

void test("empty frontmatter is no problem and releases nothing", () => {
  assert.deepEqual(findBumpProblems("---\n---\n\nnote\n", "note.md"), []);
});
