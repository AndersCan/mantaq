import assert from "node:assert/strict";
import { test } from "node:test";
import plugin from "./oxlint-plugin.ts";

const rule = plugin.rules["no-test-io"];

interface NodeLike {
  type: string;
}

interface DeclarationOptions {
  source: string;
  specifiers: object[];
}

interface MemberOptions {
  object: string;
  property: string;
}

interface RunOptions {
  filename: string;
  nodes: NodeLike[];
}

interface Report {
  node: unknown;
  messageId: string;
}

type Handler = { bivarianceHack(node: NodeLike): void }["bivarianceHack"];

interface Visitor {
  [nodeType: string]: Handler | undefined;
}

function specifier(name: string) {
  return { type: "ImportSpecifier", imported: { type: "Identifier", name } };
}

function declaration(options: DeclarationOptions) {
  return {
    type: "ImportDeclaration",
    source: { type: "Literal", value: options.source },
    specifiers: options.specifiers,
  };
}

function namespaceSpecifier(name: string) {
  return { type: "ImportNamespaceSpecifier", local: { type: "Identifier", name } };
}

function defaultSpecifier(name: string) {
  return { type: "ImportDefaultSpecifier", local: { type: "Identifier", name } };
}

function member(options: MemberOptions) {
  return {
    type: "MemberExpression",
    object: { type: "Identifier", name: options.object },
    property: { type: "Identifier", name: options.property },
    computed: false,
  };
}

function dynamicImport(source: string) {
  return { type: "ImportExpression", source: { type: "Literal", value: source } };
}

interface DynamicTemplateImportOptions {
  expressions?: object[];
}

function dynamicTemplateImport(cooked: string, options: DynamicTemplateImportOptions = {}) {
  return {
    type: "ImportExpression",
    source: {
      type: "TemplateLiteral",
      quasis: [{ type: "TemplateElement", value: { cooked, raw: cooked } }],
      expressions: options.expressions ?? [],
    },
  };
}

function run(options: RunOptions) {
  const reports: Report[] = [];
  const visitor: Visitor = rule.create({
    filename: options.filename,
    getFilename: () => options.filename,
    report: (entry) => {
      reports.push(entry);
    },
  });
  for (const node of options.nodes) {
    visitor[node.type]?.(node);
  }
  return reports;
}

void test("flags any import from child_process at the declaration", () => {
  const node = declaration({ source: "node:child_process", specifiers: [specifier("spawn")] });
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes: [node] });
  assert.deepEqual(reports, [{ node, messageId: "testIo" }]);
});

void test("flags a namespace import from child_process", () => {
  const node = declaration({
    source: "child_process",
    specifiers: [{ type: "ImportNamespaceSpecifier", local: { name: "cp" } }],
  });
  assert.equal(run({ filename: "scripts/x.test.mjs", nodes: [node] }).length, 1);
});

void test("flags mkdtempSync from node:fs on the specifier", () => {
  const bad = specifier("mkdtempSync");
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:fs", specifiers: [specifier("readFileSync"), bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

void test("flags writeFile from fs/promises", () => {
  const bad = specifier("writeFile");
  const reports = run({
    filename: "scripts/x.test.mjs",
    nodes: [declaration({ source: "fs/promises", specifiers: [bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

void test("does not flag readFileSync from node:fs", () => {
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:fs", specifiers: [specifier("readFileSync")] })],
  });
  assert.deepEqual(reports, []);
});

void test("flags tmpdir from node:os on the specifier", () => {
  const bad = specifier("tmpdir");
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:os", specifiers: [specifier("EOL"), bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

void test("flags homedir from bare os", () => {
  const bad = specifier("homedir");
  const reports = run({
    filename: "scripts/x.test.mjs",
    nodes: [declaration({ source: "os", specifiers: [bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});

void test("does not flag unrelated modules", () => {
  const reports = run({
    filename: "scripts/x.test.mjs",
    nodes: [declaration({ source: "node:path", specifiers: [specifier("join")] })],
  });
  assert.deepEqual(reports, []);
});

void test("exempts e2e test files", () => {
  const nodes = [
    declaration({ source: "node:child_process", specifiers: [specifier("spawn")] }),
    declaration({ source: "node:fs", specifiers: [specifier("writeFileSync")] }),
    declaration({ source: "node:os", specifiers: [specifier("tmpdir")] }),
  ];
  assert.deepEqual(run({ filename: "packages/x/src/x.e2e.test.ts", nodes }), []);
  assert.deepEqual(run({ filename: "scripts/x.e2e.test.mjs", nodes }), []);
});

void test("exempts only files whose basename is e2e, not folders", () => {
  const node = declaration({ source: "node:fs", specifiers: [specifier("writeFileSync")] });
  assert.equal(run({ filename: "packages/x.e2e.test.y/x.test.ts", nodes: [node] }).length, 1);
  assert.deepEqual(run({ filename: "packages/x/x.e2e.test.ts", nodes: [node] }), []);
});

void test("does not flag type-only imports", () => {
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

void test("flags a member call on a namespace import of fs", () => {
  const nodes = [
    declaration({ source: "node:fs", specifiers: [namespaceSpecifier("fs")] }),
    member({ object: "fs", property: "writeFileSync" }),
    member({ object: "fs", property: "readFileSync" }),
  ];
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes });
  assert.deepEqual(reports, [{ node: nodes[1], messageId: "testIo" }]);
});

void test("flags a member call on a default import of fs", () => {
  const nodes = [
    declaration({ source: "node:fs", specifiers: [defaultSpecifier("fsp")] }),
    member({ object: "fsp", property: "rmSync" }),
  ];
  const reports = run({ filename: "scripts/x.test.mjs", nodes });
  assert.deepEqual(reports, [{ node: nodes[1], messageId: "testIo" }]);
});

void test("does not flag a member call on an identifier not bound to fs or os", () => {
  const nodes = [member({ object: "fs", property: "writeFileSync" })];
  assert.deepEqual(run({ filename: "scripts/x.test.mjs", nodes }), []);
});

void test("flags dynamic import of child_process", () => {
  const nodes = [dynamicImport("node:child_process"), dynamicImport("child_process")];
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes });
  assert.deepEqual(reports, [
    { node: nodes[0], messageId: "testIo" },
    { node: nodes[1], messageId: "testIo" },
  ]);
});

void test("flags dynamic import of fs and os", () => {
  const nodes = [dynamicImport("node:fs"), dynamicImport("node:fs/promises"), dynamicImport("os")];
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes });
  assert.deepEqual(reports, [
    { node: nodes[0], messageId: "testIo" },
    { node: nodes[1], messageId: "testIo" },
    { node: nodes[2], messageId: "testIo" },
  ]);
});

void test("flags dynamic import of fs, child_process and os written as plain templates", () => {
  const nodes = [
    dynamicTemplateImport("node:fs"),
    dynamicTemplateImport("node:child_process"),
    dynamicTemplateImport("os"),
  ];
  const reports = run({ filename: "packages/x/src/x.test.ts", nodes });
  assert.deepEqual(reports, [
    { node: nodes[0], messageId: "testIo" },
    { node: nodes[1], messageId: "testIo" },
    { node: nodes[2], messageId: "testIo" },
  ]);
});

void test("does not flag a plain template import of a pure module or a template with expressions", () => {
  const nodes = [
    dynamicTemplateImport("node:path"),
    dynamicTemplateImport("node:fs", { expressions: [{ type: "Identifier", name: "x" }] }),
  ];
  assert.deepEqual(run({ filename: "packages/x/src/x.test.ts", nodes }), []);
});

void test("does not flag dynamic import of a pure module", () => {
  const nodes = [dynamicImport("node:path")];
  assert.deepEqual(run({ filename: "packages/x/src/x.test.ts", nodes }), []);
});

void test("flags rmSync from node:fs on the specifier", () => {
  const bad = specifier("rmSync");
  const reports = run({
    filename: "packages/x/src/x.test.ts",
    nodes: [declaration({ source: "node:fs", specifiers: [bad] })],
  });
  assert.deepEqual(reports, [{ node: bad, messageId: "testIo" }]);
});
