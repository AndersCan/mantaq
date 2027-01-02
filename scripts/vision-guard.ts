#!/usr/bin/env node
/**
 * Vision guard — makes vision.md's north star executable.
 *
 * "If it typechecks, it runs correct" and "Forcing the compiler quiet = wrong
 * path" are enforced as machine checks, not taste:
 *
 *  1. Zero type escapes in packages/core/src: `as any`, `as unknown as`,
 *     `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`. A PR that adds one
 *     fails here, so "type = behavior" is not optional.
 *  2. Export surface stays small and internal. Nothing named `Internal*` may
 *     be public (except the allowlist: `InternalEvent` is the public event
 *     contract). Total surface is capped by BUDGET_EXPORTS.
 *  3. Every public export is hand-curated: each name must appear in
 *     packages/core/API.md, the human-written frozen contract. An export that
 *     is not documented is an unvetted API and fails the guard.
 *  4. Impl size has a ceiling, per file and per package. "Complexity in impl
 *     is a bug" now has a gradient instead of being taste.
 *  5. Determinism is a north star: the runtime never reads the wall clock,
 *     randomness, or performance timers. Only real-clock.ts may. "Same
 *     inputs, same trace, always."
 *
 * Run with `vp run guard`. Wired into the root `ready` script.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { readExports } from "./lib/export-names.ts";

const CORE_SRC = join(import.meta.dirname, "..", "packages", "core", "src");
const CLOCK_FILE = join(CORE_SRC, "real-clock.ts");

// Calibrated 2026-08-25: main sat at 1445/1450 (5 lines headroom), and open
// foundation PRs #257 (snapshot by-ref) and #258 (EventRef.is sound) grow
// core/src by +38 and +15 respectively (merged total 1498) and push actor.ts
// from 545 to 564 (>550 file ceiling). Raised to absorb that legitimate,
// reviewed growth without weakening the small-core north star.
// Raised again 2026-08-25 (same day): named effects. `m.effect` takes
// `{ name, fn }`, runEffects reports which named effects actually ran, and
// TransitionInfo carries them — truthful per-effect recording replaces
// registration-based inference in @mantaq/traversal. Net +25 across four
// files; every file stays under its per-file ceiling.
// Raised again 2026-08-26 (style pass): mechanical style rules applied repo-
// wide (named function declarations over arrow consts, options-object second
// params, descriptive identifiers). Same behavior, more lines. core/src impl
// went 1445 -> ~1756 and actor.ts 545 -> 630.
// Raised again 2026-11-03: internal AbortController fallback for runtimes without
// the global (Bare), so core runs there. Net +~52 in abort.ts (ceiling 1860).
// Raised again 2026-11-04: handlers receive the typed current state (`state`), +~19
// lines of option types and call sites (ceiling 1880).
// Raised again 2026-11-17: machine(), the one typed handle tools and tests build actors from
// (+~30 lines, ceiling 1910).
// Raised again 2026-11-17: an actor has a clock only when given one, so `Actor`, the effect
// types and the builder carry a `Time` type parameter (+~15 lines, ceiling 1930).
// Raised again 2026-12-02: the builder is grouped by state (m.state(s).on / .effect,
// m.any().on), so a state chain and the any-chain have their own types (+~35 lines, ceiling 1960).
// Raised again 2026-12-10: an effect's synchronous emit waits until its step's transition is
// reported, as the docs say, so a dispatch marks the step it runs (+5 lines, ceiling 1965).
// Raised again 2026-12-28: reserved state targets are rejected where a transition enters them,
// the clock drain is registered after the constructor's checks, and an interval re-arms before
// its callback (+11 lines); a `to` naming a reserved state is rejected at construction (+3 lines,
// ceiling 1979).
const BUDGET_TOTAL_LINES = 1979;
const BUDGET_FILE_LINES = 650;
const BUDGET_EXPORTS = 33;

const FORBIDDEN = [
  { name: "as any", pattern: /\bas\s+any\b/g },
  { name: "as unknown as", pattern: /\bas\s+unknown\s+as\b/g },
  { name: "@ts-expect-error", pattern: /@ts-expect-error/g },
  { name: "@ts-ignore", pattern: /@ts-ignore/g },
  { name: "@ts-nocheck", pattern: /@ts-nocheck/g },
];

const ALLOWED_INTERNAL_EXPORTS = new Set(["InternalEvent"]);

const NONDETERMINISTIC = [
  { name: "Date.now", pattern: /Date\s*\.\s*now/g },
  { name: "new Date()", pattern: /new\s+Date\s*\(\s*\)/g },
  { name: "Math.random", pattern: /Math\s*\.\s*random/g },
  { name: "crypto randomness", pattern: /\b(?:randomUUID|getRandomValues)\b/g },
  { name: "performance.now", pattern: /performance\s*\.\s*now/g },
];

let failures = 0;
function fail(message: string) {
  console.error(`guard: ${message}`);
  failures++;
}

function* walk(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    const isTestFile = path.endsWith(".test.ts");
    const isSourceFile = /\.(?:m|c)?ts$/.test(path);
    if (statSync(path).isDirectory()) yield* walk(path);
    else if (isSourceFile && !isTestFile) yield path;
  }
}

interface LineOfOptions {
  position: number;
}

function lineOf(text: string, options: LineOfOptions) {
  return text.slice(0, options.position).split("\n").length;
}
const files = [...walk(CORE_SRC)];

for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const { name, pattern } of FORBIDDEN) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      fail(`${file}:${lineOf(text, { position: match.index })} forbidden type escape "${name}"`);
    }
  }
  if (file === CLOCK_FILE) continue;
  for (const { name, pattern } of NONDETERMINISTIC) {
    pattern.lastIndex = 0;
    for (const match of text.matchAll(pattern)) {
      fail(
        `${file}:${lineOf(text, { position: match.index })} nondeterministic source "${name}" — determinism is a north star; only real-clock.ts may read the wall clock`,
      );
    }
  }
}

const indexText = readFileSync(join(CORE_SRC, "index.ts"), "utf8");
const { names: exported, unreadable } = readExports(indexText);
for (const statement of unreadable) {
  fail(
    `public export "${statement}" hides its names; list each name in packages/core/src/index.ts`,
  );
}
for (const name of exported) {
  if (name.startsWith("Internal") && !ALLOWED_INTERNAL_EXPORTS.has(name)) {
    fail(`public export "${name}" leaks internals; nothing Internal* may be public`);
  }
}
// The allowlisted contract does not use up the budget.
const surface = [...exported].filter((name) => !ALLOWED_INTERNAL_EXPORTS.has(name)).length;
if (surface > BUDGET_EXPORTS) {
  fail(`export surface ${surface} exceeds budget ${BUDGET_EXPORTS}`);
}

const apiDocPath = join(import.meta.dirname, "..", "packages", "core", "API.md");
const apiDoc = readFileSync(apiDocPath, "utf8");
for (const name of exported) {
  if (!new RegExp(`\\b${name}\\b`).test(apiDoc)) {
    fail(`public export "${name}" is not documented in packages/core/API.md`);
  }
}

let total = 0;
for (const file of files) {
  const lines = readFileSync(file, "utf8").split("\n").length;
  total += lines;
  if (lines > BUDGET_FILE_LINES) {
    fail(`${file}: ${lines} lines exceeds file ceiling ${BUDGET_FILE_LINES}`);
  }
}
if (total > BUDGET_TOTAL_LINES) {
  fail(`core/src total ${total} lines exceeds ceiling ${BUDGET_TOTAL_LINES}`);
}

if (failures > 0) {
  console.error(`\nvision-guard: ${failures} violation(s). The north star is a machine check.`);
  process.exit(1);
}
console.log(
  `vision-guard: pass — core is clean (${files.length} files, ${total} lines, ${surface} exports)`,
);
