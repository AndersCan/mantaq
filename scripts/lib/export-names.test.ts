import { exportedNames, readExports } from "./export-names.ts";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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

void test("an exported type alias is named", () => {
  const names = exportedNames("export type InternalLeak = number;\n");
  assert.deepEqual([...names], ["InternalLeak"]);
});

void test("exported interface, function, class, enum and variable declarations are named", () => {
  const source = [
    "export interface InternalI { a: number }",
    "export function InternalF() {}",
    "export async function InternalAF() {}",
    "export function* InternalGen() {}",
    "export class InternalC {}",
    "export abstract class InternalAC {}",
    "export let InternalL = 1;",
    "export var InternalV = 1;",
    "export enum InternalE { A }",
    "export const enum InternalCE { A }",
    "export declare const InternalD: number;",
  ].join("\n");
  assert.deepEqual([...exportedNames(source)].sort(), [
    "InternalAC",
    "InternalAF",
    "InternalC",
    "InternalCE",
    "InternalD",
    "InternalE",
    "InternalF",
    "InternalGen",
    "InternalI",
    "InternalL",
    "InternalV",
  ]);
});

void test("a braced export with an inline type modifier names the value, not the modifier", () => {
  const names = exportedNames("export { type A, B };\n");
  assert.deepEqual([...names].sort(), ["A", "B"]);
});

void test("an export written in a line or block comment is not an export", () => {
  const source = "// export { Secret };\n/* export const Hidden = 1; */\nexport const Shown = 1;\n";
  assert.deepEqual([...exportedNames(source)], ["Shown"]);
});

void test("an export written inside a string is not an export", () => {
  const source = 'const doc = "export { Fake } from \\"./f.ts\\"";\nexport const Real = 1;\n';
  assert.deepEqual([...exportedNames(source)], ["Real"]);
});

void test("an export * from statement is unreadable, not silently skipped", () => {
  const reading = readExports('export * from "./x.ts";\nexport const A = 1;\n');
  assert.deepEqual(reading.unreadable, ['export * from "./x.ts";']);
  assert.deepEqual([...reading.names], ["A"]);
});

void test("an export type * from statement is unreadable", () => {
  const reading = readExports('export type * from "./t.ts";\n');
  assert.equal(reading.unreadable.length, 1);
  assert.deepEqual([...reading.names], []);
});

void test("an export default is unreadable", () => {
  const reading = readExports("export default 1;\n");
  assert.equal(reading.unreadable.length, 1);
});

void test("a destructured export is unreadable", () => {
  const reading = readExports("export const { a } = obj;\n");
  assert.equal(reading.unreadable.length, 1);
});

void test("a const with several declarators is unreadable, since later names are unseen", () => {
  const reading = readExports("export const a = 1, InternalB = 2;\n");
  assert.equal(reading.unreadable.length, 1);
});

void test("a second declarator with a type or on its own line is unreadable too", () => {
  const typed = readExports("export const a = one, InternalB: number = 2;\n");
  const wrapped = readExports("export const a = one,\n  InternalB = 2;\n");
  assert.deepEqual([typed.unreadable.length, wrapped.unreadable.length], [1, 1]);
});

void test("the real core barrel reads with no unreadable export", () => {
  const indexPath = join(import.meta.dirname, "..", "..", "packages", "core", "src", "index.ts");
  const reading = readExports(readFileSync(indexPath, "utf8"));
  assert.deepEqual(reading.unreadable, []);
  assert.ok(reading.names.has("Actor"));
  assert.ok(reading.names.has("InternalEvent"));
});
