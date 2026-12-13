import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { createProgramStore } from "../ast/programs/program-store.ts";
import { inspectModule, type ModuleOptions } from "../inspect/inspect.ts";
import { inspectFiles } from "./inspect-files.ts";
import { VIZ_USAGE, vizCommand, type VizCommandIo } from "./viz-command.ts";

const FIXTURES = join(import.meta.dirname, "../fixtures");
const CLEAN = join(FIXTURES, "clean.ts");
const ANSWER = join(FIXTURES, "answer.ts");
const WARNING = join(FIXTURES, "bad-expectations.ts");
const NO_MACHINE = join(FIXTURES, "no-machines.ts");
const BROKEN = join(FIXTURES, "broken-import.ts");

function importFile(file: string): Promise<Record<string, unknown>> {
  return import(file);
}

function parseFailure(): unknown {
  try {
    JSON.parse("{");
  } catch (error: unknown) {
    return error;
  }
  return undefined;
}
const caught = parseFailure();

interface HarnessOptions {
  present: ReadonlyArray<string>;
  load?: ModuleOptions["load"];
}

/** Imports a file, except BROKEN, whose load rejects with `caught`. */
function loadFailingBroken(file: string): Promise<Record<string, unknown>> {
  return file === BROKEN ? Promise.reject(caught) : importFile(file);
}

/** Records every io call, in order, as one string per call. */
function harness(options: HarnessOptions) {
  const events: string[] = [];
  const load = options.load ?? loadFailingBroken;
  const io: VizCommandIo = {
    exists: (file) => {
      events.push(`exists ${file}`);
      return options.present.includes(file);
    },
    load: (file) => {
      events.push(`load ${file}`);
      return load(file);
    },
    resolve: (file) => (file.startsWith("/") ? file : join(FIXTURES, file)),
    write: (text) => {
      events.push(`write ${text}`);
    },
    log: (line) => {
      events.push(`log ${line}`);
    },
    exit: (code) => {
      events.push(`exit ${code}`);
    },
  };
  return { io, events };
}

/** The document of these files, as inspectFiles builds it for the command. */
function inspected(files: ReadonlyArray<string>) {
  return inspectFiles(files, {
    inspect: (file) => inspectModule(file, { load: importFile, programs: createProgramStore() }),
  });
}

describe("vizCommand contract", () => {
  test("with no argument, logs the usage line and exits 2 without checking, loading or writing", async () => {
    const run = harness({ present: [] });
    await vizCommand([], run.io);
    expect(run.events).toEqual([`log ${VIZ_USAGE}`, "exit 2"]);
  });

  test("an argument starting with a dash, even alone, logs the usage line and exits 2 before any check", async () => {
    const run = harness({ present: [CLEAN] });
    await vizCommand([CLEAN, "-"], run.io);
    expect(run.events).toEqual([`log ${VIZ_USAGE}`, "exit 2"]);
  });

  test("each argument goes through resolve, and the existence check and load get the resolved path", async () => {
    const run = harness({ present: [CLEAN], load: () => Promise.resolve({}) });
    await vizCommand(["clean.ts"], run.io);
    expect(run.events).toEqual([
      `exists ${CLEAN}`,
      `load ${CLEAN}`,
      "log mantaq-viz: clean: clean is not a machine(...) value",
      "log mantaq-viz: no machine found",
      "exit 1",
    ]);
  });

  test("a preview path is dropped before any check: never checked, loaded or inspected", async () => {
    const run = harness({ present: [] });
    await vizCommand(["/app/chair.preview.ts"], run.io);
    expect(run.events).toEqual(["log mantaq-viz: no machine found", "exit 1"]);
  });

  test("each kept path that does not exist is logged in argument order, then exits 1 with nothing loaded or written", async () => {
    const run = harness({ present: ["/app/b.ts"] });
    await vizCommand(["/app/a.ts", "/app/b.ts", "/app/c.ts"], run.io);
    expect(run.events).toEqual([
      "exists /app/a.ts",
      "exists /app/b.ts",
      "exists /app/c.ts",
      "log mantaq-viz: /app/a.ts: no such file",
      "log mantaq-viz: /app/c.ts: no such file",
      "exit 1",
    ]);
  });

  test("the document text is written whole in one write, after the logs, then exit 0 follows", async () => {
    const run = harness({ present: [ANSWER, CLEAN] });
    const expected = await inspected([ANSWER, CLEAN]);
    const expectedLogs = expected.warnings.map((warning) => `log mantaq-viz: ${warning}`);
    await vizCommand([ANSWER, CLEAN], run.io);
    expect(run.events).toEqual([
      `exists ${ANSWER}`,
      `exists ${CLEAN}`,
      `load ${ANSWER}`,
      `load ${CLEAN}`,
      ...expectedLogs,
      `write ${expected.text}`,
      "exit 0",
    ]);
  });

  test("each path is kept once and sorted: the written document does not depend on argument order", async () => {
    const run = harness({ present: [ANSWER, CLEAN] });
    const expected = await inspected([ANSWER, CLEAN]);
    await vizCommand([CLEAN, ANSWER, CLEAN], run.io);
    expect(run.events.filter((event) => event.startsWith("write "))).toEqual([
      `write ${expected.text}`,
    ]);
  });

  test("exit is called exactly once and last, and the promise resolves after it", async () => {
    const run = harness({ present: [CLEAN] });
    const result = await vizCommand([CLEAN], run.io);
    expect(run.events.filter((event) => event.startsWith("exit "))).toEqual(["exit 0"]);
    expect(run.events.at(-1)).toBe("exit 0");
    expect(result).toBeUndefined();
  });

  test("a file whose load throws is logged as could not inspect, with the thrown value stringified", async () => {
    const run = harness({ present: [BROKEN] });
    await vizCommand([BROKEN], run.io);
    expect(run.events).toEqual([
      `exists ${BROKEN}`,
      `load ${BROKEN}`,
      `log mantaq-viz: ${BROKEN}: could not inspect (${String(caught)})`,
      "exit 1",
    ]);
  });

  test("any failed file exits 1 and nothing is written, and the promise still resolves", async () => {
    const run = harness({ present: [CLEAN, BROKEN] });
    const result = await vizCommand([CLEAN, BROKEN], run.io);
    expect(run.events.filter((event) => event.startsWith("write "))).toEqual([]);
    expect(run.events.filter((event) => event.startsWith("exit "))).toEqual(["exit 1"]);
    expect(result).toBeUndefined();
  });

  test("failed files are logged before the warnings, and each warning is logged as mantaq-viz: <warning>", async () => {
    const run = harness({ present: [WARNING, BROKEN] });
    const expectedWarnings = (await inspected([WARNING])).warnings.map(
      (warning) => `log mantaq-viz: ${warning}`,
    );
    await vizCommand([WARNING, BROKEN], run.io);
    expect(run.events.slice(4)).toEqual([
      `log mantaq-viz: ${BROKEN}: could not inspect (${String(caught)})`,
      ...expectedWarnings,
      "exit 1",
    ]);
  });

  test("when no machine is found, logs the no machine line and exits 1 without writing", async () => {
    const run = harness({ present: [NO_MACHINE] });
    await vizCommand([NO_MACHINE], run.io);
    expect(run.events).toEqual([
      `exists ${NO_MACHINE}`,
      `log mantaq-viz: ${NO_MACHINE}: no exported machine(...) found`,
      "log mantaq-viz: no machine found",
      "exit 1",
    ]);
  });
});
