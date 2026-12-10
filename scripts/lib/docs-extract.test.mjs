import assert from "node:assert/strict";
import { nodeOnlyName } from "./docs-extract.mjs";
import { test } from "node:test";

test("a double-quoted node: import is reported with its quotes", () => {
  assert.equal(nodeOnlyName('import { join } from "node:path";'), '"node:path"');
});

test("a single-quoted node: import is reported with its quotes", () => {
  assert.equal(nodeOnlyName("import { join } from 'node:path';"), "'node:path'");
});

test("a bare built-in import is reported", () => {
  assert.equal(nodeOnlyName('import { join } from "path";'), '"path"');
  assert.equal(nodeOnlyName("import { readFileSync } from 'fs';"), "'fs'");
});

test("a bare package import is not reported", () => {
  assert.equal(nodeOnlyName('import { cfg } from "@mantaq/core";'), undefined);
  assert.equal(nodeOnlyName("import { describe } from 'vitest';"), undefined);
});
