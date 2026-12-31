/** Pure source-text extractors shared by the docs:check gates. */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";

export function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else if (entry.endsWith(".mdx")) out.push(full);
  }
  return out;
}

export function read(file: string): string {
  return readFileSync(file, "utf8");
}

export function extractIds(source: string): Set<string> {
  const ids = new Set<string>();
  for (const match of source.matchAll(/state\("([^"]+)"\)/g)) ids.add(match[1]);
  for (const match of source.matchAll(/event\("([^"]+)"\)/g)) ids.add(match[1]);
  for (const match of source.matchAll(/(?:states|events)\("([^"]+)"\)/g)) ids.add(match[1]);
  for (const match of source.matchAll(/(?:states|events)\("[^"]+"(,\s*"([^"]+)"\s*)+\)/g)) {
    for (const arg of match[0].matchAll(/"([^"]+)"/g)) ids.add(arg[1]);
  }
  for (const match of source.matchAll(/matches\(\s*[^,]+,\s*"([^"]+)"/g)) {
    for (const token of match[1].split(".")) ids.add(token);
  }
  return ids;
}

export function extractExports(file: string): Set<string> {
  const source = read(file);
  const exports = new Set<string>();
  for (const match of source.matchAll(/export\s+(?:type\s+)?\{([^}]+)\}/g)) {
    for (const raw of match[1].split(",")) {
      let name = raw.trim().replace(/^type\s+/, "");
      name = name.split(" as ")[0].trim();
      if (name) exports.add(name);
    }
  }
  for (const match of source.matchAll(
    /export\s+(?:type\s+)?(?:class|function|const|interface|type)\s+(\w+)/g,
  )) {
    exports.add(match[1]);
  }
  return exports;
}

export function extractImports(source: string): Map<string, Set<string>> {
  const imports = new Map<string, Set<string>>();
  for (const match of source.matchAll(/import\s+type\s*\{([^}]+)\}\s*from\s*"(@mantaq\/[^"]+)"/g)) {
    for (const name of splitImportNames(match[1])) {
      const names = imports.get(match[2]) ?? new Set<string>();
      imports.set(match[2], names);
      names.add(name);
    }
  }
  for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"(@mantaq\/[^"]+)"/g)) {
    for (const name of splitImportNames(match[1])) {
      const names = imports.get(match[2]) ?? new Set<string>();
      imports.set(match[2], names);
      names.add(name);
    }
  }
  return imports;
}

function splitImportNames(list: string): string[] {
  return list
    .split(",")
    .map((s) => s.trim().replace(/^type\s+/, ""))
    .map((s) => s.split(" as ")[0].trim())
    .filter(Boolean);
}

// `<!-- docs-check: skip -->` in markdown; MDX has no HTML comments, so `{/* docs-check: skip */}` there.
const SNIPPET_MARKER =
  /^(?:<!--\s*docs-check:\s*(\w+)\s*-->|\{\/\*\s*docs-check:\s*(\w+)\s*\*\/\})$/;

/**
 * A fence line: its indent and `>` quote marks, its run of backticks or tildes, and the language
 * (any attributes after it are ignored).
 */
const FENCE = /^((?:\s*>)*\s*)(`{3,}(?!.*`)|~{3,})\s*([\w-]*)/;

/** A line inside a block that is only a fence: its run of backticks or tildes, and what follows. */
const FENCE_LINE = /^\s*(`{3,}|~{3,})(.*)$/;

interface TsBlock {
  line: number;
  code: string;
  skip: boolean;
  separate: boolean;
}

interface UnquoteOptions {
  /** how many quote marks the block's opening line has */
  count: number;
}

/** The line without `options.count` quote marks (`>`, each with one optional space); undefined once it leaves the quote. */
function unquote(line: string, options: UnquoteOptions): string | undefined {
  let rest = line;
  for (let mark = 0; mark < options.count; mark++) {
    const found = rest.match(/^\s*>\s?/);
    if (!found) return undefined;
    rest = rest.slice(found[0].length);
  }
  return rest;
}

interface FenceStepOptions {
  /** the opening fence's run of backticks or tildes */
  fence: string;
}

/** +1 for a fence of the opening character and length or more that opens a language, -1 for a bare one that closes, else 0. */
function fenceStep(line: string, options: FenceStepOptions): number {
  const [, run = "", rest = ""] = line.match(FENCE_LINE) ?? [];
  if (run[0] !== options.fence[0] || run.length < options.fence.length) return 0;
  return rest.trim() === "" ? -1 : 1;
}

interface ClosingLineOptions {
  index: number;
  fence: string;
  quotes: number;
  indent: number;
  /** whether a nested language fence opens a level; false for a ts block, whose body is code */
  nests: boolean;
}

interface ClosingLine {
  close: number;
  closed: boolean;
  body: string[];
}

/**
 * Scans a block from its opening line. A nested fence of a language adds 1 to the depth when the
 * block `nests` (a ts block does not: a language fence in its code is just code), a bare one takes
 * 1; the block closes at depth 0. A quoted block also ends at a line without its quote marks.
 */
function closingLine(lines: string[], options: ClosingLineOptions): ClosingLine {
  const body: string[] = [];
  let depth = 1;
  for (let close = options.index + 1; close < lines.length; close++) {
    const rest = unquote(lines[close], { count: options.quotes });
    if (rest === undefined) return { close, closed: false, body };
    const step = fenceStep(rest, { fence: options.fence });
    if (step < 0 || options.nests) depth += step;
    if (depth === 0) return { close, closed: true, body };
    body.push(rest.slice(Math.min(options.indent, rest.search(/\S|$/))));
  }
  return { close: lines.length, closed: false, body };
}

/** The marker on the last non-blank line before a block. */
function markerOf(before: string[]): string | undefined {
  const previous = before.findLast((line) => line.trim() !== "") ?? "";
  const [, inHtml, inMdx] = previous.trim().match(SNIPPET_MARKER) ?? [];
  return inHtml ?? inMdx;
}

/**
 * `ts` and `typescript` fenced blocks with their 1-based start line. Other blocks are skipped to
 * their closing fence, nested fences included, so a `ts` fence shown inside one is not extracted.
 * A `skip` or `separate` marker on the previous non-blank line flags the block (see snippetChains).
 */
export function extractTsBlocks(source: string): TsBlock[] {
  const lines = source.split(/\r\n|\r|\n/);
  const blocks: TsBlock[] = [];
  for (let index = 0; index < lines.length; index++) {
    const [, space, fence, language] = lines[index].match(FENCE) ?? [];
    if (fence === undefined) continue;
    const start = index;
    const isTs = language === "ts" || language === "typescript";
    const found = closingLine(lines, {
      index,
      fence,
      quotes: (space.match(/>/g) ?? []).length,
      indent: space.replace(/>\s?/g, "").length,
      nests: !isTs,
    });
    if (!isTs && !found.closed) continue;
    index = found.closed ? found.close : found.close - 1;
    if (!isTs) continue;
    const marker = markerOf(lines.slice(0, start));
    blocks.push({
      line: start + 1,
      code: found.body.join("\n"),
      skip: marker === "skip",
      separate: marker === "separate",
    });
  }
  return blocks;
}

/**
 * A docs page's checked blocks as chains: a page's blocks build on the ones before them,
 * so each chain is compiled as one file. A `separate` block starts a new chain.
 */
export function snippetChains(blocks: TsBlock[]): TsBlock[][] {
  const chains: TsBlock[][] = [];
  for (const block of blocks) {
    if (block.skip) continue;
    if (block.separate || chains.length === 0) chains.push([]);
    chains[chains.length - 1].push(block);
  }
  return chains;
}

const IMPORT_STATEMENT = /^import\s+(type\s+)?([^;=]*?)\s+from\s*["']([^"']+)["'];?[ \t]*$/gm;

interface ImportNameOptions {
  typeOnly: string | undefined;
}

/** A named import as a `type` one when its statement is `import type` (`statement.typeOnly`). */
function importName(name: string, options: ImportNameOptions): string {
  if (!options.typeOnly || name.startsWith("type ")) return name;
  return `type ${name}`;
}

/** The merged `import { ... }` line for one module; a name imported both ways keeps the value import. */
function namedImportLine([module, names]: [string, Set<string>]): string {
  const kept = [...names].filter((name) => !(name.startsWith("type ") && names.has(name.slice(5))));
  const list = kept.join(", ");
  return `import { ${list} } from "${module}";`;
}

interface ChainBlock {
  line: number;
  code: string;
}

interface JoinChainOptions {
  /** the module a block's import specifier compiles against */
  resolve: (from: string) => string;
}

interface JoinedChain {
  code: string;
  headerLines: number;
  segments: { start: number; blockLine: number }[];
}

/**
 * One file for a chain of blocks. Every block's imports move into one merged header, so two
 * blocks may import the same name; their lines are blanked, so each block keeps its line count.
 * `segments` maps the file back: the block at `blockLine` starts at file line `start`.
 */
export function joinChain(chain: ChainBlock[], options: JoinChainOptions): JoinedChain {
  const named = new Map<string, Set<string>>();
  const whole = new Set<string>();
  const bodies = chain.map((block) =>
    block.code.replace(IMPORT_STATEMENT, (statement, typeOnly, clause, from) => {
      const module = options.resolve(from);
      const typeWord = typeOnly ?? "";
      const [, defaultName, list]: (string | undefined)[] =
        clause.match(/^(?:([\w$]+)\s*,\s*)?\{([^}]*)\}$/) ?? [];
      if (list === undefined) whole.add(`import ${typeWord}${clause} from "${module}";`);
      if (defaultName) whole.add(`import ${defaultName} from "${module}";`);
      const names = named.get(module) ?? new Set<string>();
      named.set(module, names);
      const parts = (list ?? "").split(",").map((part) => part.trim());
      for (const name of parts.filter(Boolean)) names.add(importName(name, { typeOnly }));
      return "\n".repeat(statement.split("\n").length - 1);
    }),
  );
  const used = [...named].filter(([, names]) => names.size > 0);
  const header = [...whole, ...used.map(namedImportLine)];
  const segments: { start: number; blockLine: number }[] = [];
  let start = header.length + 1;
  for (const [index, block] of chain.entries()) {
    segments.push({ start, blockLine: block.line });
    start += bodies[index].split("\n").length;
  }
  return { code: [...header, ...bodies].join("\n") + "\n", headerLines: header.length, segments };
}

/**
 * The first Node-only name in code (a `node:` import, `import.meta.dirname`/`filename`,
 * `process.`, `__dirname`, `__filename`), else undefined. A fresh Vite project has no Node types.
 */
export function nodeOnlyName(code: string): string | undefined {
  const match = code.match(
    /"node:[^"]*"|'node:[^']*'|import\.meta\.(?:dirname|filename)|\bprocess\.|\b__dirname\b|\b__filename\b/,
  );
  if (match) return match[0];
  for (const specifier of code.matchAll(/\b(?:from|import)\s*\(?\s*(["'])([^"'\n]+)\1/g)) {
    if (builtinModules.includes(specifier[2])) return specifier[1] + specifier[2] + specifier[1];
  }
  return undefined;
}
