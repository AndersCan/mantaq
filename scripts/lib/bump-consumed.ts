#!/usr/bin/env node
/**
 * Exit 0 when a bump file deleted between `old` and `new` (or the working tree,
 * when `new` is omitted) releases a package whose version changed in the same range.
 * Usage: bump-consumed.ts <old> [new]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { parseBumpFile } from "@varlock/bumpy";

type Rev = string | undefined;

function gitLines(args: string[]): string[] {
  const out = execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  return out.split("\n").filter((line) => line !== "");
}

/** File content at a revision, or in the working tree when the revision is undefined. */
function readAt(rev: Rev, file: string): string | undefined {
  if (rev === undefined) return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  try {
    return execFileSync("git", ["show", `${rev}:${file}`], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return undefined;
  }
}

function packageField(text: string | undefined, field: "name" | "version"): string | undefined {
  if (text === undefined) return undefined;
  try {
    const value: unknown = JSON.parse(text)[field];
    return typeof value === "string" ? value : undefined;
  } catch {
    return undefined;
  }
}

/** Names of packages whose `version` differs between old and new. */
function packagesWithChangedVersion(old: string, rev: Rev): Set<string> {
  const changed = new Set<string>();
  const files = gitLines([
    "diff",
    "--name-only",
    old,
    ...(rev ? [rev] : []),
    "--",
    "*package.json",
  ]);
  for (const file of files) {
    const before = readAt(old, file);
    const after = readAt(rev, file);
    if (packageField(before, "version") === packageField(after, "version")) continue;
    const name = packageField(after, "name") ?? packageField(before, "name");
    if (name !== undefined) changed.add(name);
  }
  return changed;
}

/** Names released by the bump files deleted between old and new, parsed at old. */
function namesFromDeletedBumpFiles(old: string, rev: Rev): Set<string> {
  const names = new Set<string>();
  const args = ["diff", "--name-only", "--diff-filter=D", old, ...(rev ? [rev] : [])];
  for (const file of gitLines([...args, "--", ".bumpy/*.md"])) {
    if (file === ".bumpy/README.md") continue;
    const source = readAt(old, file);
    if (source === undefined) continue;
    for (const release of parseBumpFile(source, file).bumpFile?.releases ?? []) {
      names.add(release.name);
    }
  }
  return names;
}

function main(): number {
  const [old, rev] = process.argv.slice(2);
  const changed = packagesWithChangedVersion(old, rev || undefined);
  const deleted = namesFromDeletedBumpFiles(old, rev || undefined);
  const consumed = [...changed].some((name) => deleted.has(name));
  if (!consumed) {
    console.error(
      `no deleted bump file releases a changed package (changed: ${[...changed].join(", ") || "none"}; deleted bump files release: ${[...deleted].join(", ") || "none"})`,
    );
  }
  return consumed ? 0 : 1;
}

process.exitCode = main();
