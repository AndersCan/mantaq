import { snippetName } from "./snippet-name.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

void test("paths that differ only in punctuation get different names", () => {
  const names = ["zz-a-b.mdx", "zz-a.b.mdx", "zz_a-b.mdx", "zz/a-b.mdx", "zz-a_b.mdx"].map(
    snippetName,
  );
  assert.equal(new Set(names).size, names.length);
});

void test("a name never contains a double underscore, so suffixes cannot collide", () => {
  assert.equal(snippetName("a__b/c__L1").includes("__"), false);
});

void test("letters and digits pass through unchanged", () => {
  assert.equal(snippetName("Docs2a"), "Docs2a");
});

void test("a long path gets a name that fits a 255-byte file name, and stays distinct", () => {
  const punctuation = "a-".repeat(40);
  const folder = `apps/docs/src/content/docs/${punctuation}`;
  const names = ["end.mdx", "ends.mdx", "e-nd.mdx"].map((file) => snippetName(folder + file));
  assert.equal(new Set(names).size, names.length);
  for (const name of names) {
    assert.ok(`${name}__C999999.ts`.length <= 255, `${name.length} characters`);
    assert.match(name, /^\w+$/);
    assert.equal(name.includes("__"), false);
  }
});

void test("a long path of multi-byte characters gets a name that fits in 255 bytes", () => {
  const folder = "é日🍲".repeat(20);
  const names = [`docs/${folder}/end.mdx`, `docs/${folder}/ends.mdx`].map(snippetName);
  assert.equal(new Set(names).size, names.length);
  for (const name of names) assert.ok(Buffer.byteLength(`${name}__C999999.ts`) <= 255, name);
});
