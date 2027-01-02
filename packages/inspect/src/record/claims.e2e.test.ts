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
    expect(claimRuns({ testPath, file, runs: runsOf("adds"), done: false }).clash).toBeUndefined();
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
    expect(
      claimRuns({ testPath: first, file, runs: runsOf("one"), done: true }).clash,
    ).toBeUndefined();
    expect(claimRuns({ testPath: second, file, runs: runsOf("two"), done: true }).clash).toBe(
      "a.test.ts",
    );
    // The later file withdrew, so the earlier one sees no clash and keeps its runs.
    expect(
      claimRuns({ testPath: first, file, runs: runsOf("one"), done: true }).clash,
    ).toBeUndefined();
  });

  test("of two finished files whose tests nest, only the later claim withdraws", () => {
    const { dir, file } = scratch();
    // Named so the later-named file claims second on a tie in the clock.
    const first = join(dir, "cart.test.js");
    const second = join(dir, "cart.test.ts");
    writeFileSync(first, "");
    writeFileSync(second, "");
    const past = new Date(Date.now() - 60_000);
    utimesSync(first, past, past);
    utimesSync(second, past, past);
    const both = JSON.stringify({ cart: [{ name: "adds" }, { name: "adds again" }] });
    const one = JSON.stringify({ cart: [{ name: "adds" }] });
    // The later file's note is already there, as when both files end at once.
    const call = isMainThread ? process.ppid : process.pid;
    const user = process.getuid?.() ?? "user";
    const folder = join(
      tmpdir(),
      `mantaq-runs-1-${user}`,
      createHash("sha256").update(file).digest("hex"),
    );
    mkdirSync(folder, { recursive: true });
    const note = {
      call,
      changed: statSync(second).mtimeMs,
      at: Date.now() + 1000,
      done: true,
      runs: one,
    };
    writeFileSync(join(folder, "cart.test.ts"), JSON.stringify(note));
    // The earlier file keeps its runs: the later file is the one that withdraws.
    expect(claimRuns({ testPath: first, file, runs: both, done: true }).clash).toBeUndefined();
    expect(statSync(join(folder, "cart.test.js"), { throwIfNoEntry: false })).toBeDefined();
    expect(claimRuns({ testPath: second, file, runs: one, done: true }).clash).toBe("cart.test.js");
    expect(claimRuns({ testPath: first, file, runs: both, done: true }).clash).toBeUndefined();
  });

  test("a file whose tests are some of another's is covered, until it has recorded as many", () => {
    const { dir, file } = scratch();
    const whole = join(dir, "cart.test.ts");
    const part = join(dir, "cart.test.js");
    writeFileSync(whole, "");
    writeFileSync(part, "");
    const past = new Date(Date.now() - 60_000);
    utimesSync(whole, past, past);
    utimesSync(part, past, past);
    const both = JSON.stringify({ cart: [{ name: "adds" }, { name: "adds again" }] });
    const one = { file, runs: runsOf("adds"), done: false };
    const all = { file, runs: both, done: false };
    expect(claimRuns({ ...all, testPath: whole })).toEqual({ clash: undefined, covered: false });
    expect(claimRuns({ ...one, testPath: part })).toEqual({ clash: undefined, covered: true });
    expect(claimRuns({ ...all, testPath: whole })).toEqual({ clash: undefined, covered: false });
    expect(claimRuns({ ...all, testPath: part })).toEqual({ clash: undefined, covered: false });
  });

  test("a compiled .js beside its .jsx is compared like one beside a .ts", () => {
    const { dir, file } = scratch();
    const source = join(dir, "cart.test.jsx");
    const compiled = join(dir, "cart.test.js");
    writeFileSync(source, "");
    writeFileSync(compiled, "");
    const past = new Date(Date.now() - 60_000);
    utimesSync(source, past, past);
    utimesSync(compiled, past, past);
    const adds = { file, runs: runsOf("adds"), done: true };
    // Another vitest call recorded other tests: not compared.
    const call = (isMainThread ? process.ppid : process.pid) + 1;
    const changed = statSync(compiled).mtimeMs;
    plant(file, {
      name: "cart.test.js",
      note: { call, changed, at: Date.now(), done: true, runs: runsOf("removes") },
    });
    expect(claimRuns({ ...adds, testPath: source }).clash).toBeUndefined();
    // The same runs in one call are no clash; other runs are.
    expect(claimRuns({ ...adds, testPath: compiled }).clash).toBeUndefined();
    // The .jsx claimed a second before, so the later claim of other runs in this call withdraws.
    plant(file, {
      name: "cart.test.jsx",
      note: {
        call: isMainThread ? process.ppid : process.pid,
        changed: statSync(source).mtimeMs,
        at: Date.now() - 1_000,
        done: true,
        runs: runsOf("adds"),
      },
    });
    const removes = { ...adds, runs: runsOf("removes") };
    expect(claimRuns({ ...removes, testPath: compiled }).clash).toBe("cart.test.jsx");
  });

  test("a superset is not covering when it is another call's, stale, or has other tests", () => {
    const { dir, file } = scratch();
    const whole = join(dir, "cart.test.ts");
    const part = join(dir, "cart.test.js");
    writeFileSync(whole, "");
    writeFileSync(part, "");
    const past = new Date(Date.now() - 60_000);
    utimesSync(whole, past, past);
    utimesSync(part, past, past);
    const changed = statSync(part).mtimeMs;
    const call = isMainThread ? process.ppid : process.pid;
    const one = { testPath: whole, file, runs: runsOf("adds"), done: false };
    const both = JSON.stringify({ cart: [{ name: "adds" }, { name: "adds again" }] });
    // Another vitest call recorded the superset.
    plant(file, {
      name: "cart.test.js",
      note: { call: call + 1, changed, at: Date.now(), done: false, runs: both },
    });
    expect(claimRuns(one)).toEqual({ clash: undefined, covered: false });
    // The superset is from an older version of the file than ours.
    plant(file, {
      name: "cart.test.js",
      note: { call, changed, at: past.getTime() - 60_000, done: false, runs: both },
    });
    expect(claimRuns(one)).toEqual({ clash: undefined, covered: false });
    // Larger, but its tests are not ours.
    const other = JSON.stringify({ cart: [{ name: "x" }, { name: "y" }, { name: "z" }] });
    plant(file, {
      name: "cart.test.js",
      note: { call, changed, at: Date.now(), done: false, runs: other },
    });
    expect(claimRuns(one).covered).toBe(false);
  });
});

interface PlantOptions {
  /** The test file whose note it is. */
  name: string;
  note: object;
}

/** Writes another test file's note into the folder of `file`, as that file's own run would. */
function plant(file: string, options: PlantOptions): void {
  const user = process.getuid?.() ?? "user";
  const folder = join(
    tmpdir(),
    `mantaq-runs-1-${user}`,
    createHash("sha256").update(file).digest("hex"),
  );
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, options.name), JSON.stringify(options.note));
}
