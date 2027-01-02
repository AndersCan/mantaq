import { extractTsBlocks, joinChain, nodeOnlyName, snippetChains } from "./docs-extract.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

void test("a double-quoted node: import is reported with its quotes", () => {
  assert.equal(nodeOnlyName('import { join } from "node:path";'), '"node:path"');
});

void test("a single-quoted node: import is reported with its quotes", () => {
  assert.equal(nodeOnlyName("import { join } from 'node:path';"), "'node:path'");
});

void test("a bare built-in import is reported", () => {
  assert.equal(nodeOnlyName('import { join } from "path";'), '"path"');
  assert.equal(nodeOnlyName("import { readFileSync } from 'fs';"), "'fs'");
});

void test("a bare package import is not reported", () => {
  assert.equal(nodeOnlyName('import { cfg } from "@mantaq/core";'), undefined);
  assert.equal(nodeOnlyName("import { describe } from 'vitest';"), undefined);
});

void test("an MDX skip marker flags the next block skip; a separate marker flags it separate", () => {
  const source = [
    "{/* docs-check: skip */}",
    "",
    "```ts",
    "type A;",
    "```",
    "<!-- docs-check: separate -->",
    "```ts",
    "const a = 1;",
    "```",
  ].join("\n");
  assert.deepEqual(
    extractTsBlocks(source).map(({ line, skip, separate }) => ({ line, skip, separate })),
    [
      { line: 3, skip: true, separate: false },
      { line: 7, skip: false, separate: true },
    ],
  );
});

void test("chains drop skipped blocks and start anew at a separate block", () => {
  const blocks = [
    { line: 1, code: "a", skip: false, separate: false },
    { line: 5, code: "b", skip: true, separate: false },
    { line: 9, code: "c", skip: false, separate: false },
    { line: 13, code: "d", skip: false, separate: true },
  ];
  assert.deepEqual(
    snippetChains(blocks).map((chain) => chain.map((block) => block.line)),
    [[1, 9], [13]],
  );
});

void test("a joined chain merges its imports and keeps each block's lines in place", () => {
  const chain = [
    { line: 10, code: 'import { Actor, state } from "@mantaq/core";\nconst a = state("a")();' },
    {
      line: 20,
      code: 'import {\n  Actor,\n  type Snapshot,\n} from "@mantaq/core";\nimport { order } from "./checkout";\nActor;',
    },
  ];
  const joined = joinChain(chain, {
    resolve: (from) => (from === "./checkout" ? "./checkout.ts" : from),
  });
  const lines = joined.code.split("\n");
  assert.deepEqual(lines.slice(0, 2), [
    'import { Actor, state, type Snapshot } from "@mantaq/core";',
    'import { order } from "./checkout.ts";',
  ]);
  assert.deepEqual(joined.segments, [
    { start: 3, blockLine: 10 },
    { start: 5, blockLine: 20 },
  ]);
  assert.equal(lines[3], 'const a = state("a")();');
  assert.equal(lines[9], "Actor;");
});

void test("a side-effect import stays in its block and does not swallow the lines after it", () => {
  const chain = [
    { line: 1, code: 'import "./setup";\nconst a = 1;\nexport { a } from "./other";' },
  ];
  const joined = joinChain(chain, { resolve: (from) => from });
  assert.equal(joined.headerLines, 0);
  assert.equal(joined.code, 'import "./setup";\nconst a = 1;\nexport { a } from "./other";\n');
});

void test("a ts fence with attributes, tildes or more backticks is extracted", () => {
  for (const [open, close] of [
    ['```ts title="a.ts" {1}', "```"],
    ["~~~typescript", "~~~"],
    ["````ts", "````"],
  ]) {
    const [block] = extractTsBlocks([open, "const a = 1;", close, "text"].join("\n"));
    assert.deepEqual([block?.line, block?.code], [1, "const a = 1;"]);
  }
});

void test("a ts fence shown inside another block is not extracted; one after it is", () => {
  const source = [
    "````md",
    "```ts",
    "shown",
    "```",
    "````",
    "```tsx",
    "```",
    "```ts",
    "real",
    "```",
  ];
  assert.deepEqual(
    extractTsBlocks(source.join("\n")).map(({ line, code }) => ({ line, code })),
    [{ line: 8, code: "real" }],
  );
});

void test("a block of another language runs to the next bare fence, and a ts block after it is found", () => {
  const unclosed = ["```mermaid", "graph TD", "", "```ts", "shown", "```"];
  const source = [...unclosed, "```ts", "real", "```"].join("\n");
  assert.deepEqual(
    extractTsBlocks(source).map(({ line, code }) => ({ line, code })),
    [{ line: 7, code: "real" }],
  );
});

void test("a ts fence inside a md block, even one nested in a bare fence, is not extracted", () => {
  assert.deepEqual(extractTsBlocks('```md\n```ts\nconst x: number = "no";\n```\n```\n'), []);
});

void test("a ts fence inside a blockquote is extracted without its quote marks", () => {
  const [block] = extractTsBlocks("> ```ts\n>   const a: number = 1;\n>\n> const b = a;\n> ```\n");
  assert.deepEqual([block?.line, block?.code], [1, "  const a: number = 1;\n\nconst b = a;"]);
});

void test("a quoted block ends at a line without its quote marks", () => {
  const source = "> ```ts\n> const a = 1;\nafter\n```ts\nconst b = 2;\n```\n";
  assert.deepEqual(
    extractTsBlocks(source).map(({ line, code }) => ({ line, code })),
    [
      { line: 1, code: "const a = 1;" },
      { line: 4, code: "const b = 2;" },
    ],
  );
});

void test("a ts block after a nested md block is found", () => {
  const source = ["````md", "```ts", "shown", "```", "````", "```ts", "real", "```"].join("\n");
  assert.deepEqual(
    extractTsBlocks(source).map(({ line, code }) => ({ line, code })),
    [{ line: 6, code: "real" }],
  );
});

void test("a block closes at its first bare fence, so a ts block after that is found", () => {
  const source = ["```md", "```ts", "shown", "```", "```ts", "real", "```", "```"].join("\n");
  assert.deepEqual(
    extractTsBlocks(source).map(({ line, code }) => ({ line, code })),
    [{ line: 5, code: "real" }],
  );
});

void test("a block is closed only by a bare fence of its own character", () => {
  const source = ["```md", "~~~", "```ts", "shown", "```", "```ts", "real", "```"].join("\n");
  assert.deepEqual(
    extractTsBlocks(source).map(({ line, code }) => ({ line, code })),
    [{ line: 6, code: "real" }],
  );
});

void test("an unclosed block of another language runs to the end of the file, as on GitHub", () => {
  const source = ["```mermaid", "graph TD", "~~~ts", "shown", "~~~"].join("\n");
  assert.deepEqual(extractTsBlocks(source), []);
});

void test("an unclosed block in a list item or a quote ends with it", () => {
  for (const unclosed of [
    ["- item", "  ```sh", "  ls", ""],
    ["> ```sh", "> ls", ""],
  ]) {
    const source = [...unclosed, "text", "```ts", "real", "```"].join("\n");
    assert.deepEqual(
      extractTsBlocks(source).map(({ code }) => code),
      ["real"],
    );
  }
});

void test("a fence indented 4 or more columns is code text: it opens no block", () => {
  for (const indent of ["    ", "\t", "  \t"]) {
    const source = ["Text:", "", `${indent}\`\`\`ts`, `${indent}shown`, "", "```ts", "real", "```"];
    assert.deepEqual(
      extractTsBlocks(source.join("\n")).map(({ line, code }) => ({ line, code })),
      [{ line: 6, code: "real" }],
    );
  }
});

void test("a fence indented 4 or more columns does not close a block; one indented 3 does", () => {
  for (const indent of ["    ", "\t"]) {
    const [block] = extractTsBlocks(`\`\`\`ts\na\n${indent}\`\`\`\nb\n\`\`\`\n`);
    assert.equal(block?.code, `a\n${indent}\`\`\`\nb`);
  }
  assert.equal(extractTsBlocks("```ts\na\n   ```\nb\n")[0]?.code, "a");
});

void test("a fence in a list item is measured from the item's text", () => {
  for (const source of [
    "1.  Step\n\n    ```ts\n    real\n    ```\n",
    "- a\n  - b\n\n    ```ts\n    real\n    ```\n",
    "10. Step\n\n    More.\n\n    ```ts\n    real\n    ```\n",
  ]) {
    assert.deepEqual(
      extractTsBlocks(source).map(({ code }) => code),
      ["real"],
    );
  }
});

void test("a blank line inside a list item does not end it: a fence after it is still in the item", () => {
  const source = "- item\n  ```sh\n  ls\n\n  ```ts\n  real\n  ```\n  ```\n";
  assert.deepEqual(
    extractTsBlocks(source).map(({ code }) => code),
    [],
  );
});

void test("a list item's text starts after a marker's spaces: a fence past the text's indent is in it", () => {
  assert.deepEqual(
    extractTsBlocks("1. Step\n\n  ```ts\nreal\n```\n").map(({ code }) => code),
    ["real"],
  );
});

void test("a tab after a list marker counts to the next tab stop", () => {
  assert.deepEqual(
    extractTsBlocks("-\titem\n\n      ```ts\n      real\n      ```").map(({ code }) => code),
    ["real"],
  );
});

void test("a quote-prefixed fence indented 4 columns before its quote mark is code text", () => {
  assert.deepEqual(extractTsBlocks("    > ```ts\n    > const a = 1;\n    > ```"), []);
});

void test("a quoted ts block in a list item is extracted", () => {
  assert.deepEqual(
    extractTsBlocks("- item\n\n    > ```ts\n    > x\n    > ```\n").map(({ code }) => code),
    ["x"],
  );
});

void test("a ts block ends at its own closing fence when its body holds a language fence", () => {
  const source = [
    "```ts",
    "const a = 1;",
    "```md",
    "prose",
    "```",
    "text",
    "more",
    "```ts",
    "const b = 2;",
    "```",
  ].join("\n");
  assert.deepEqual(
    extractTsBlocks(source).map(({ line, code }) => ({ line, code })),
    [
      { line: 1, code: "const a = 1;\n```md\nprose" },
      { line: 8, code: "const b = 2;" },
    ],
  );
});

void test("a ts block in a file with Windows line endings is extracted without its carriage returns", () => {
  const source = "```ts\r\nconst a = 1;\r\n```\r\n\r\n```ts\r\nconst b = 2;\r\n```\r\n";
  const blocks = extractTsBlocks(source);
  assert.deepEqual(
    blocks.map(({ line, code }) => ({ line, code })),
    [
      { line: 1, code: "const a = 1;" },
      { line: 5, code: "const b = 2;" },
    ],
  );
  assert.ok(blocks.every((block) => !block.code.includes("\r")));
});

void test("a file with lone CR line endings gives the blocks and lines of its LF copy", () => {
  const source = "```ts\nconst a = 1;\n```\n\n```ts\nconst b = 2;\n```\n";
  assert.deepEqual(extractTsBlocks(source.replaceAll("\n", "\r")), extractTsBlocks(source));
  assert.equal(extractTsBlocks(source).length, 2);
});
