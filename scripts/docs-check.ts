#!/usr/bin/env node
/**
 * Docs gates. Enforced by the docs-write skill.
 *
 * Gate A — Example continuity. Every state/event ID used in narrative docs
 *          pages exists in the canonical registry (checkout example).
 * Gate B — API truth. Every @mantaq/* import in docs is a real package export.
 * Gate C — Canonical example typechecks (packages/examples).
 * Gate D — Snippets typecheck. Every ```ts block in README.md,
 *          packages/<pkg>/README.md and skills/mantaq/*.md compiles against the workspace packages.
 *          So do the blocks of each docs page, joined in order into one file (imports merged),
 *          since a page's blocks build on each other.
 *          Opt out (rare: intentionally partial snippets) with
 *          `<!-- docs-check: skip -->` on the line before the fence. MDX has no HTML
 *          comments: there, put `docs-check: skip` in a JSX comment instead.
 *          `docs-check: separate` starts a new file for a page block that stands alone.
 *          Skill blocks, skipped ones included, may not use Node-only names:
 *          a fresh Vite project has no Node types.
 *
 * Narrative pages: all of apps/docs/src/content/docs except reference/*.
 * Reference pages are exempt from Gate A but still checked by Gate B.
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  extractExports,
  extractTsBlocks,
  extractIds,
  joinChain,
  extractImports,
  nodeOnlyName,
  read,
  snippetChains,
  walkFiles,
} from "./lib/docs-extract.ts";
import { snippetName } from "./lib/snippet-name.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const DOCS_DIR = join(ROOT, "apps/docs/src/content/docs");
const EXAMPLE_TEST = join(ROOT, "packages/examples/checkout.test.ts");
const EXAMPLE_MDX = join(ROOT, "docs/canonical-example.mdx");
const CORE_INDEX = join(ROOT, "packages/core/src/index.ts");
const SUGAR_INDEX = join(ROOT, "packages/sugar/src/index.ts");
const PBT_INDEX = join(ROOT, "packages/pbt/src/index.ts");
const TEST_INDEX = join(ROOT, "packages/testkit/src/index.ts");
const TRAVERSAL_INDEX = join(ROOT, "packages/traversal/src/index.ts");

const BUILTIN_ALLOW = new Set(["__error"]);
const PACKAGE_INDEX = new Map([
  ["@mantaq/core", CORE_INDEX],
  ["@mantaq/sugar", SUGAR_INDEX],
  ["@mantaq/pbt", PBT_INDEX],
  ["@mantaq/test", TEST_INDEX],
  ["@mantaq/traversal", TRAVERSAL_INDEX],
  ["@mantaq/inspect", join(ROOT, "packages/inspect/src/index.ts")],
  ["@mantaq/inspect/vite", join(ROOT, "packages/inspect/src/vite/vite.ts")],
  ["@mantaq/inspect/astro", join(ROOT, "packages/inspect/src/astro/astro.ts")],
  ["@mantaq/viz", join(ROOT, "packages/viz/src/index.ts")],
]);

let failures = 0;

function fail(message: string) {
  failures++;
  console.error(`  ✗ ${message}`);
}

function pass(message: string) {
  console.log(`  ✓ ${message}`);
}

console.log("docs:check");
console.log("");

// ── Gate A: example continuity ────────────────────────────────────────────
console.log("Gate A — example continuity");

const registry = new Set(BUILTIN_ALLOW);
for (const entityId of extractIds(read(EXAMPLE_TEST))) registry.add(entityId);
for (const entityId of extractIds(read(EXAMPLE_MDX))) registry.add(entityId);

function extractRegionKeys(source: string) {
  const keys = new Set<string>();
  for (const match of source.matchAll(/regions\s*:\s*\{([^}]*)\}/g)) {
    for (const arg of match[1].matchAll(/(\w+)\s*:/g)) keys.add(arg[1]);
  }
  for (const match of source.matchAll(/regions\["(\w+)"\]/g)) keys.add(match[1]);
  return keys;
}

const pages = walkFiles(DOCS_DIR);
const narrative = pages.filter((p) => !p.includes("/reference/"));

let checkedPages = 0;
for (const page of narrative) {
  const source = read(page);
  const used = extractIds(source);
  const pageRegions = extractRegionKeys(source);
  const bad = [...used].filter((id) => !registry.has(id) && !pageRegions.has(id));
  checkedPages++;
  if (bad.length > 0) {
    fail(`${relative(ROOT, page)} — non-canonical IDs: ${bad.join(", ")}`);
  } else if (used.size > 0) {
    pass(`${relative(ROOT, page)} — ${[...used].sort().join(", ")}`);
  } else {
    pass(`${relative(ROOT, page)} — no entities`);
  }
}
if (checkedPages === 0) fail("no narrative docs pages found");

// ── Gate B: API truth ─────────────────────────────────────────────────────
console.log("Gate B — API truth");

const realExports = new Map();
for (const [pkg, indexFile] of PACKAGE_INDEX) {
  realExports.set(pkg, extractExports(indexFile));
}

let importViolations = 0;
for (const page of pages) {
  const imports = extractImports(read(page));
  for (const [pkg, names] of imports) {
    const valid = realExports.get(pkg);
    if (!valid) {
      fail(`${relative(ROOT, page)} — imports unknown package ${pkg}`);
      importViolations++;
      continue;
    }
    for (const name of names) {
      if (!valid.has(name)) {
        fail(`${relative(ROOT, page)} — ${pkg} does not export ${name}`);
        importViolations++;
      }
    }
  }
}
if (importViolations === 0) pass("all @mantaq/* imports match real exports");

// ── Gate C: canonical example typechecks ──────────────────────────────────
console.log("Gate C — canonical example typechecks");

const tsc = spawnSync("npx", ["tsc", "--noEmit"], {
  cwd: join(ROOT, "packages/examples"),
  encoding: "utf8",
});
if (tsc.status === 0) {
  pass("packages/examples typechecks");
} else {
  fail("packages/examples failed typecheck:\n" + tsc.stdout + tsc.stderr);
}

// ── Gate D: README, skill and docs page snippets typecheck ────────────────
console.log("Gate D — README, skill and docs page snippets typecheck");

const SNIPPET_DIR = join(ROOT, "node_modules/.cache/mantaq-readme-snippets");
rmSync(SNIPPET_DIR, { recursive: true, force: true });
mkdirSync(join(SNIPPET_DIR, "node_modules/@mantaq"), { recursive: true });
mkdirSync(join(SNIPPET_DIR, "node_modules/@types"), { recursive: true });

const readmes = [join(ROOT, "README.md")];
for (const dir of readdirSync(join(ROOT, "packages"))) {
  const pkgDir = join(ROOT, "packages", dir);
  const pkgJson = join(pkgDir, "package.json");
  if (!existsSync(pkgJson)) continue;
  const name = JSON.parse(read(pkgJson)).name;
  if (name?.startsWith("@mantaq/")) {
    symlinkSync(pkgDir, join(SNIPPET_DIR, "node_modules", name), "dir");
  }
  if (existsSync(join(pkgDir, "README.md"))) readmes.push(join(pkgDir, "README.md"));
}
// The agent skill's code blocks are copied by agents: they compile too.
const SKILL_DIR = join(ROOT, "skills/mantaq");
for (const file of readdirSync(SKILL_DIR)) {
  if (file.endsWith(".md")) readmes.push(join(SKILL_DIR, file));
}
// Third-party modules README snippets import, borrowed from the package that depends on them.
for (const [module, owner] of [
  ["vitest", "core"],
  ["vite", "core"],
  ["@types/node", "core"],
  ["lit-html", "lit"],
]) {
  const target = join(ROOT, "packages", owner, "node_modules", module);
  symlinkSync(target, join(SNIPPET_DIR, "node_modules", module), "dir");
}

interface SnippetOrigin {
  doc: string;
  segments: { start: number; blockLine: number }[];
}

/** Each generated file: the doc it came from, and where each of its blocks starts. */
const snippetOrigin = new Map<string, SnippetOrigin>();
let skipped = 0;
for (const readme of readmes) {
  const slug = snippetName(relative(ROOT, readme));
  for (const block of extractTsBlocks(read(readme))) {
    const nodeName = readme.startsWith(SKILL_DIR) ? nodeOnlyName(block.code) : undefined;
    if (nodeName) {
      fail(
        `${relative(ROOT, readme)}:${block.line} uses ${nodeName}: a fresh Vite project has no Node types`,
      );
    }
    if (block.skip) {
      skipped++;
      continue;
    }
    const file = `${slug}__L${block.line}.ts`;
    snippetOrigin.set(file, {
      doc: relative(ROOT, readme),
      segments: [{ start: 1, blockLine: block.line }],
    });
    writeFileSync(join(SNIPPET_DIR, file), block.code + "\n");
  }
}
/** A docs page block's import specifier: `./checkout` and `../checkout` are apps/docs/src/content/docs/checkout.ts. */
function resolve(from: string) {
  return /^\.\.?\/checkout$/.test(from) ? "./checkout.ts" : from;
}

/** A page's blocks build on each other, so each chain of them compiles as one file. */
symlinkSync(join(DOCS_DIR, "checkout.ts"), join(SNIPPET_DIR, "checkout.ts"));
let pageBlocks = 0;
for (const page of pages) {
  const slug = snippetName(relative(ROOT, page));
  const blocks = extractTsBlocks(read(page));
  skipped += blocks.filter((block) => block.skip).length;
  for (const [index, chain] of snippetChains(blocks).entries()) {
    const joined = joinChain(chain, { resolve });
    const chainNumber = index + 1;
    const file = `${slug}__C${chainNumber}.ts`;
    snippetOrigin.set(file, { doc: relative(ROOT, page), segments: joined.segments });
    writeFileSync(join(SNIPPET_DIR, file), joined.code);
    pageBlocks += chain.length;
  }
}
writeFileSync(join(SNIPPET_DIR, "package.json"), JSON.stringify({ type: "module" }));
writeFileSync(
  join(SNIPPET_DIR, "tsconfig.json"),
  JSON.stringify({
    compilerOptions: {
      target: "esnext",
      lib: ["es2023", "dom", "dom.iterable"],
      moduleDetection: "force",
      module: "nodenext",
      moduleResolution: "nodenext",
      types: ["node", "vite/client"],
      strict: true,
      noEmit: true,
      allowImportingTsExtensions: true,
      isolatedModules: true,
      verbatimModuleSyntax: true,
      skipLibCheck: true,
    },
    include: ["*.ts"],
  }),
);

const snippetTsc = spawnSync(
  join(ROOT, "packages/examples/node_modules/.bin/tsc"),
  ["-p", SNIPPET_DIR, "--pretty", "false"],
  { encoding: "utf8" },
);
interface DocPositionOptions {
  line: number;
  col: string;
}

/**
 * `doc:line:col` for a line of a generated file; an import line of a chain names the chain's first block.
 */
function docPosition(file: string, position: DocPositionOptions) {
  const origin = snippetOrigin.get(file);
  if (!origin) return `${file}(${position.line},${position.col})`;
  const segment =
    origin.segments.findLast((candidate) => candidate.start <= position.line) ?? origin.segments[0];
  const docLine = segment.blockLine + Math.max(position.line - segment.start + 1, 0);
  return `${origin.doc}:${docLine}:${position.col} (block at line ${segment.blockLine})`;
}

const snippetCount = [...snippetOrigin.keys()].filter((file) => file.includes("__L")).length;
if (snippetTsc.status === 0) {
  pass(
    `${snippetCount} README snippets and ${pageBlocks} docs page blocks typecheck (${skipped} opted out)`,
  );
} else {
  const output = (snippetTsc.stdout + snippetTsc.stderr).replace(
    /(?:[^\s(]*\/)?(?<file>\w+__[LC]\d+\.ts)\((?<line>\d+),(?<col>\d+)\)/g,
    (...match) => {
      const { file, line, col } = match.at(-1);
      return docPosition(file, { line: Number(line), col });
    },
  );
  fail("README snippets or docs page blocks failed typecheck:\n" + output);
}

console.log("");
if (failures > 0) {
  console.error(`docs:check FAILED (${failures} violation${failures > 1 ? "s" : ""})`);
  process.exit(1);
}
console.log("docs:check PASSED");
