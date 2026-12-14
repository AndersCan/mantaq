import { describe, expect, test } from "vite-plus/test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { inspectModule } from "../inspect/inspect.ts";

const FIXTURES = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures");
function load(path: string) {
  return import(path);
}
const start = { kind: "event" as const, event: "start", payload: {} };

describe("recorded runs read from disk", () => {
  test("coverage runs effects: a tick the page's list keeps is counted once", async () => {
    const dir = mkdtempSync(join(tmpdir(), "runs-"));
    mkdirSync(join(dir, "__runs__"));
    const started = { kind: "event", event: "start", payload: {} };
    const wait = { kind: "advance", ms: 1000 };
    const ticked = { kind: "event", event: "ticked", payload: {} };
    const steps = [started, wait, ticked, wait, ticked];
    writeFileSync(
      join(dir, "__runs__", "a.json"),
      JSON.stringify({ ticker: [{ name: "twice", end: "counting", steps }] }),
    );
    writeFileSync(
      join(dir, "ticker.ts"),
      `export * from ${JSON.stringify(join(FIXTURES, "ticker.ts"))};\n`,
    );
    const { machines } = await inspectModule(join(dir, "ticker.ts"), {
      load: (path) => import(path),
      fuzz: { iterations: 0 },
    });
    const [shown] = machines;
    const edge = shown?.edges.find((each) => each.event === "ticked");
    expect({ runs: shown?.runs, tested: edge?.tested }).toEqual({
      runs: [{ name: "twice", steps }],
      tested: { hits: 2 },
    });
  });

  test("an unknown event drops the run with a warning", async () => {
    const sidecar = JSON.stringify({
      retry: [
        {
          name: "stale",
          end: "idle",
          steps: [{ kind: "event", event: "nonexistent", payload: {} }],
        },
      ],
    });
    const dir = mkdtempSync(join(tmpdir(), "runs-"));
    mkdirSync(join(dir, "__runs__"));
    writeFileSync(join(dir, "__runs__", "a.json"), sidecar);
    writeFileSync(
      join(dir, "retry.ts"),
      `export * from ${JSON.stringify(join(FIXTURES, "retry.ts"))};\n`,
    );
    const result = await inspectModule(join(dir, "retry.ts"), { load, fuzz: { iterations: 0 } });
    expect(result.warnings).toEqual([
      'retry: run "stale" dropped: unknown event "nonexistent"',
      "retry: fuzz never reached: connected, connecting, lockedOut, idle -connect-> connecting (ran 0 iterations, stopped: iteration cap). Raise fuzz.timeLimitMs / iterations or add a named run to `tests`.",
    ]);
  });

  test("a run whose end differs is dropped with the replay warning", async () => {
    const file = join(FIXTURES, "timed.ts");
    const dir = mkdtempSync(join(tmpdir(), "runs-"));
    mkdirSync(join(dir, "__runs__"));
    writeFileSync(
      join(dir, "__runs__", "a.json"),
      JSON.stringify({ timed: [{ name: "wrong", end: "error", steps: [start] }] }),
    );
    writeFileSync(join(dir, "timed.ts"), `export * from ${JSON.stringify(file)};\n`);
    const result = await inspectModule(join(dir, "timed.ts"), { load, fuzz: { iterations: 0 } });
    expect(result.warnings).toEqual([
      `timed: run "wrong" dropped: replays to waiting, the test ended in error. The page builds the actor with only a VirtualClock; a test that passes other options can end elsewhere. Build this test's actor with only the clock, or give the factory defaults that act like those options.`,
      "timed: fuzz never reached: error, waiting, idle -start-> waiting (ran 0 iterations, stopped: iteration cap). Raise fuzz.timeLimitMs / iterations or add a named run to `tests`.",
    ]);
  });
});
