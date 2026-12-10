/** Pure source-text extractors shared by the docs:check gates. */

import { readdirSync, readFileSync, statSync } from "node:fs";
import { builtinModules } from "node:module";
import { join } from "node:path";

export function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walkFiles(full));
    else if (entry.endsWith(".mdx")) out.push(full);
  }
  return out;
}

export function read(file) {
  return readFileSync(file, "utf8");
}

export function extractIds(source) {
  const ids = new Set();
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

export function extractExports(file) {
  const source = read(file);
  const exports = new Set();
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

export function extractImports(source) {
  const imports = new Map();
  for (const match of source.matchAll(/import\s+type\s*\{([^}]+)\}\s*from\s*"(@mantaq\/[^"]+)"/g)) {
    for (const name of splitImportNames(match[1])) {
      if (!imports.has(match[2])) imports.set(match[2], new Set());
      imports.get(match[2]).add(name);
    }
  }
  for (const match of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*"(@mantaq\/[^"]+)"/g)) {
    for (const name of splitImportNames(match[1])) {
      if (!imports.has(match[2])) imports.set(match[2], new Set());
      imports.get(match[2]).add(name);
    }
  }
  return imports;
}

function splitImportNames(list) {
  return list
    .split(",")
    .map((s) => s.trim().replace(/^type\s+/, ""))
    .map((s) => s.split(" as ")[0].trim())
    .filter(Boolean);
}

const SNIPPET_SKIP_MARKER = "<!-- docs-check: skip -->";

/**
 * ```ts fenced blocks in a markdown file, with their 1-based start line.
 * A block whose previous non-blank line is SNIPPET_SKIP_MARKER is flagged `skip`.
 */
export function extractTsBlocks(source) {
  const lines = source.split("\n");
  const blocks = [];
  for (let index = 0; index < lines.length; index++) {
    const open = lines[index].match(/^(\s*)```(?:ts|typescript)\s*$/);
    if (!open) continue;
    const indent = open[1].length;
    const body = [];
    let close = index + 1;
    while (close < lines.length && !/^\s*```\s*$/.test(lines[close])) {
      body.push(lines[close].slice(Math.min(indent, lines[close].search(/\S|$/))));
      close++;
    }
    let previous = index - 1;
    while (previous >= 0 && lines[previous].trim() === "") previous--;
    const skip = previous >= 0 && lines[previous].trim() === SNIPPET_SKIP_MARKER;
    blocks.push({ line: index + 1, code: body.join("\n"), skip });
    index = close;
  }
  return blocks;
}

/**
 * The first Node-only name in code (a `node:` import, `import.meta.dirname`/`filename`,
 * `process.`, `__dirname`, `__filename`), else undefined. A fresh Vite project has no Node types.
 */
export function nodeOnlyName(code) {
  const match = code.match(
    /"node:[^"]*"|'node:[^']*'|import\.meta\.(?:dirname|filename)|\bprocess\.|\b__dirname\b|\b__filename\b/,
  );
  if (match) return match[0];
  for (const specifier of code.matchAll(/\b(?:from|import)\s*\(?\s*(["'])([^"'\n]+)\1/g)) {
    if (builtinModules.includes(specifier[2])) return specifier[1] + specifier[2] + specifier[1];
  }
  return undefined;
}
