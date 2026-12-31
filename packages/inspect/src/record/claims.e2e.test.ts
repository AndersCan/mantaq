import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isMainThread } from "node:worker_threads";
import { describe, expect, test } from "vite-plus/test";
import { claimRuns } from "./claims.ts";

function runsOf(name: string): string {
  return JSON.stringify({ cart: [{ name }] });
}

/** A folder of its own, so no note from another test is in the way. */
function scratch(): { dir: string; file: string } {
  const dir = mkdtempSync(join(tmpdir(), "claims-"));
  return { dir, file: join(dir, "__runs__", "cart.test.json") };
}

describe("claimRuns", () => {
  test("a claim whose runs are not JSON is not a clash", () => {
    const { dir, file } = scratch();
    const sibling = join(dir, "cart.test.js");
    writeFileSync(sibling, "");
    const testPath = join(dir, "cart.test.ts");
    writeFileSync(testPath, "");
    const user = process.getuid?.() ?? "user";
    const folder = join(
      tmpdir(),
      `mantaq-runs-1-${user}`,
      createHash("sha256").update(file).digest("hex"),
    );
    const call = isMainThread ? process.ppid : process.pid;
    const note = {
      call,
      changed: statSync(sibling).mtimeMs,
      at: Date.now(),
      done: false,
      runs: "x",
    };
    mkdirSync(folder, { recursive: true });
    writeFileSync(join(folder, "cart.test.js"), JSON.stringify(note));
    expect(claimRuns({ testPath, file, runs: runsOf("adds"), done: false })).toBeUndefined();
  });

  test("of two files with different tests, the one that claimed later withdraws", () => {
    const { dir, file } = scratch();
    const first = join(dir, "a.test.ts");
    const second = join(dir, "b.test.js");
    writeFileSync(first, "");
    writeFileSync(second, "");
    // Written long before either claims, so no file's mtime is later than a claim's time, whatever the clock.
    const past = new Date(Date.now() - 60_000);
    utimesSync(first, past, past);
    utimesSync(second, past, past);
    // Both ended, so the clash holds with CI set too: CI compares only finished files.
    expect(claimRuns({ testPath: first, file, runs: runsOf("one"), done: true })).toBeUndefined();
    expect(claimRuns({ testPath: second, file, runs: runsOf("two"), done: true })).toBe(
      "a.test.ts",
    );
    // The later file withdrew, so the earlier one sees no clash and keeps its runs.
    expect(claimRuns({ testPath: first, file, runs: runsOf("one"), done: true })).toBeUndefined();
  });
});
