import assert from "node:assert/strict";
import { test } from "node:test";
import plugin from "./oxlint-plugin.mjs";

const rule = plugin.rules["no-test-io"];

/**
 * @typedef {object} DeclarationOptions
 * @property {string} source
 * @property {object[]} specifiers
 */

/**
 * @typedef {object} RunOptions
 * @property {string} filename
 * @property {object[]} nodes
 */

/** @param {string} name */
function specifier(name) {
  return { type: "ImportSpecifier", imported: { type: "Identifier", name } };
}

/** @param {DeclarationOptions} options */
function declaration(options) {
  return {
    type: "ImportDeclaration",
    source: { type: "Literal", value: options.source },
    specifiers: options.specifiers,
  };
}

/** @param {string} name */
function namespaceSpecifier(name) {
  return { type: "ImportNamespaceSpecifier", local: { type: "Identifier", name } };
}

/** @param {string} name */
function defaultSpecifier(name) {
  return { type: "ImportDefaultSpecifier", local: { type: "Identifier", name } };
}

/**
 * @typedef {object} MemberOptions
 * @property {string} object
 * @property {string} property
 */

/** @param {MemberOptions} options */
function member(options) {
  return {
    type: "MemberExpression",
    object: { type: "Identifier", name: options.object },
    property: { type: "Identifier", name: options.property },
    computed: false,
  };
}

/** @param {string} source */
function dynamicImport(source) {
  return { type: "ImportExpression", source: { type: "Literal", value: source } };
}

/** @param {RunOptions} options */
function run(options) {
  const reports = [];
  const visitor = rule.create({
    filename: options.filename,
    report: (entry) => reports.push(entry),
  });
  for (const node of options.nodes) {
    visitor[node.type]?.(node);
  }
  return reports;
}

test("flags any import from child_process at the declaration", () => {
  const node = declaration({ source: "node:child_process", specifiers: [specifier("spawn")] });
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes: [node] });
  assert.deepEqual(reports, [{ node, messageId: "testIo" }]);
});

test("flags a namespace import from child_process", () => {
  const node = declaration({
    source: "child_process",
    specifiers: [{ type: "ImportNamespaceSpecifier", local: { name: "cp" } }],
  });
  assert.equal(run({ filename: "scripts/x.test.mjs", nodes: [node] }).length, 1);
});

test("flags mkdtempSync from node:fs on the specifier", () => {
  const bad = specifier("mkdtempSync");
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:fs", specifiers: [specifier("readFileSync"), bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

test("flags writeFile from fs/promises", () => {
  const bad = specifier("writeFile");
  const reports = run({
    filename: "scripts/x.test.mjs",
    nodes: [declaration({ source: "fs/promises", specifiers: [bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

test("does not flag readFileSync from node:fs", () => {
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:fs", specifiers: [specifier("readFileSync")] })],
  });
  assert.deepEqual(reports, []);
});

test("flags tmpdir from node:os on the specifier", () => {
  const bad = specifier("tmpdir");
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:os", specifiers: [specifier("EOL"), bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

test("flags homedir from bare os", () => {
  const bad = specifier("homedir");
  const reports = run({
    filename: "scripts/x.test.mjs",
    nodes: [declaration({ source: "os", specifiers: [bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

test("does not flag unrelated modules", () => {
  const reports = run({
    filename: "scripts/x.test.mjs",
    nodes: [declaration({ source: "node:path", specifiers: [specifier("join")] })],
  });
  assert.deepEqual(reports, []);
});

test("exempts e2e test files", () => {
  const nodes = [
    declaration({ source: "node:child_process", specifiers: [specifier("spawn")] }),
    declaration({ source: "node:fs", specifiers: [specifier("writeFileSync")] }),
    declaration({ source: "node:os", specifiers: [specifier("tmpdir")] }),
  ];
  assert.deepEqual(run({ filename: "packages/x/src/x.e2e.test.ts", nodes }), []);
  assert.deepEqual(run({ filename: "scripts/x.e2e.test.mjs", nodes }), []);
});

test("exempts only files whose basename is e2e, not folders", () => {
  const node = declaration({ source: "node:fs", specifiers: [specifier("writeFileSync")] });
  assert.equal(run({ filename: "packages/x.e2e.test.y/x.test.ts", nodes: [node] }).length, 1);
  assert.deepEqual(run({ filename: "packages/x/x.e2e.test.ts", nodes: [node] }), []);
});

test("does not flag type-only imports", () => {
  const nodes = [
    {
      ...declaration({ source: "node:child_process", specifiers: [specifier("ChildProcess")] }),
      importKind: "type",
    },
    {
      ...declaration({
        source: "node:fs",
        specifiers: [{ ...specifier("WriteStream"), importKind: "type" }],
      }),
    },
  ];
  assert.deepEqual(run({ filename: "packages/x/src/x.test.ts", nodes }), []);
});

test("flags a member call on a namespace import of fs", () => {
  const nodes = [
    declaration({ source: "node:fs", specifiers: [namespaceSpecifier("fs")] }),
    member({ object: "fs", property: "writeFileSync" }),
    member({ object: "fs", property: "readFileSync" }),
  ];
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes });
  assert.deepEqual(reports, [{ node: nodes[1], messageId: "testIo" }]);
});

test("flags a member call on a default import of fs", () => {
  const nodes = [
    declaration({ source: "node:fs", specifiers: [defaultSpecifier("fsp")] }),
    member({ object: "fsp", property: "rmSync" }),
  ];
  const reports = run({ filename: "scripts/x.test.mjs", nodes });
  assert.deepEqual(reports, [{ node: nodes[1], messageId: "testIo" }]);
});

test("does not flag a member call on an identifier not bound to fs or os", () => {
  const nodes = [member({ object: "fs", property: "writeFileSync" })];
  assert.deepEqual(run({ filename: "scripts/x.test.mjs", nodes }), []);
});

test("flags dynamic import of child_process", () => {
  const nodes = [dynamicImport("node:child_process"), dynamicImport("child_process")];
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes });
  assert.deepEqual(reports, [
    { node: nodes[0], messageId: "testIo" },
    { node: nodes[1], messageId: "testIo" },
  ]);
});

test("flags rmSync from node:fs on the specifier", () => {
  const bad = specifier("rmSync");
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:fs", specifiers: [bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});
