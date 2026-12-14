import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { createProgramStore } from "../ast/programs/program-store.ts";
import { inspectModule } from "../inspect/inspect.ts";
import { fakeIo } from "./fake-io.ts";
import { inspectFiles } from "./inspect-files.ts";
import { VIZ_USAGE, vizCommand } from "./viz-command.ts";

const FIXTURES = join(import.meta.dirname, "../fixtures");
const CLEAN = join(FIXTURES, "clean.ts");
const ANSWER = join(FIXTURES, "answer.ts");
const NO_MACHINES = join(FIXTURES, "no-machines.ts");

function importFile(file: string): Promise<Record<string, unknown>> {
  return import(file);
}

function present(files: ReadonlyArray<string>) {
  return (file: string) => files.includes(file);
}

test("no argument logs the usage line and exits 2 without loading anything", async () => {
  const run = fakeIo({ cwd: "/app", load: importFile, exists: present([]) });
  await vizCommand([], run.io);
  expect({
    logged: run.logged(),
    exits: run.exits(),
    loaded: run.loaded(),
    written: run.written(),
  }).toEqual({ logged: [VIZ_USAGE], exits: [2], loaded: [], written: [] });
});

test("a flag anywhere in the arguments gives the usage line and exits 2, checking nothing", async () => {
  const run = fakeIo({ cwd: "/app", load: importFile, exists: present([CLEAN]) });
  await vizCommand([CLEAN, "--out=x"], run.io);
  expect({ logged: run.logged(), exits: run.exits(), checked: run.checked() }).toEqual({
    logged: [VIZ_USAGE],
    exits: [2],
    checked: [],
  });
});

test("relative arguments resolve against the working folder before the existence check", async () => {
  const run = fakeIo({ cwd: "/app", load: () => Promise.resolve({}), exists: present([]) });
  await vizCommand(["a.ts"], run.io);
  expect(run.checked()).toEqual(["/app/a.ts"]);
});

test("each missing file is logged with its resolved path, in argument order, then exit 1 without loading", async () => {
  const run = fakeIo({ cwd: "/app", load: importFile, exists: present(["/app/b.ts"]) });
  await vizCommand(["a.ts", "b.ts", "/x/c.ts"], run.io);
  expect({ logged: run.logged(), exits: run.exits(), loaded: run.loaded() }).toEqual({
    logged: ["mantaq-viz: /app/a.ts: no such file", "mantaq-viz: /x/c.ts: no such file"],
    exits: [1],
    loaded: [],
  });
});

test("a preview file is dropped unchecked, so a lone preview argument reports no machine", async () => {
  const run = fakeIo({ cwd: "/app", load: importFile, exists: present([]) });
  await vizCommand(["chair.preview.ts"], run.io);
  expect({
    checked: run.checked(),
    loaded: run.loaded(),
    logged: run.logged(),
    exits: run.exits(),
  }).toEqual({
    checked: [],
    loaded: [],
    logged: ["mantaq-viz: no machine found"],
    exits: [1],
  });
});

test("a machine file writes the same document as inspectFiles, then exit 0", async () => {
  const run = fakeIo({ cwd: "/app", load: importFile, exists: present([CLEAN]) });
  const expected = await inspectFiles([CLEAN], {
    inspect: (file) => inspectModule(file, { load: importFile, programs: createProgramStore() }),
  });
  await vizCommand([CLEAN], run.io);
  expect({ written: run.written(), exits: run.exits(), logged: run.logged() }).toEqual({
    written: [expected.text],
    exits: [0],
    logged: expected.warnings.map((warning) => `mantaq-viz: ${warning}`),
  });
});

test("a repeated argument is loaded once and the document does not depend on argument order", async () => {
  const run = fakeIo({ cwd: "/app", load: importFile, exists: present([ANSWER, CLEAN]) });
  await vizCommand([ANSWER, CLEAN, ANSWER], run.io);
  const sorted = fakeIo({ cwd: "/app", load: importFile, exists: present([ANSWER, CLEAN]) });
  await vizCommand([CLEAN, ANSWER], sorted.io);
  expect({ loaded: run.loaded(), written: run.written() }).toEqual({
    loaded: [ANSWER, CLEAN].sort(),
    written: sorted.written(),
  });
});

test("a file whose load throws is logged as could not inspect, exits 1 and writes nothing", async () => {
  const failure = new Error("boom");
  const run = fakeIo({
    cwd: "/app",
    load: () => Promise.reject(failure),
    exists: present([CLEAN]),
  });
  await vizCommand([CLEAN], run.io);
  expect({ logged: run.logged(), exits: run.exits(), written: run.written() }).toEqual({
    logged: [`mantaq-viz: ${CLEAN}: could not inspect (${String(failure)})`],
    exits: [1],
    written: [],
  });
});

test("a file with no machine exports reports no machine found and exits 1 without writing", async () => {
  const run = fakeIo({ cwd: "/app", load: importFile, exists: present([NO_MACHINES]) });
  await vizCommand([NO_MACHINES], run.io);
  expect({ logged: run.logged(), exits: run.exits(), written: run.written() }).toEqual({
    logged: [
      `mantaq-viz: ${NO_MACHINES}: no exported machine(...) found`,
      "mantaq-viz: no machine found",
    ],
    exits: [1],
    written: [],
  });
});
