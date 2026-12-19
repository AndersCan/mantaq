import { exportedNames } from "./export-names.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

void test("an aliased export is named by its public name, not the local one", () => {
  const names = exportedNames('export { Context as InternalContext } from "./context.ts";\n');
  assert.ok(names.has("InternalContext"));
  assert.ok(!names.has("Context"));
});

void test("an internal local name re-exported under a public alias is named by the alias", () => {
  const names = exportedNames('export { InternalX as X } from "./x.ts";\n');
  assert.ok(names.has("X"));
  assert.ok(!names.has("InternalX"));
});

void test("every specifier in a braced export list is named", () => {
  const names = exportedNames("export { A, B as C, D };\n");
  assert.deepEqual([...names].sort(), ["A", "C", "D"]);
});

void test("a type-only braced export is named by its public name", () => {
  const names = exportedNames("export type { T as U } from './t.ts';\n");
  assert.deepEqual([...names], ["U"]);
});

void test("an exported const is named", () => {
  const names = exportedNames("export const InternalY = 1;\n");
  assert.deepEqual([...names], ["InternalY"]);
});

void test("a namespace re-export is named by its alias", () => {
  const names = exportedNames('export * as InternalNs from "./ns.ts";\n');
  assert.deepEqual([...names], ["InternalNs"]);
});
