import { describe, expect, test } from "vite-plus/test";
import type { VizMachine } from "@mantaq/viz";
import { serializeViz } from "@mantaq/viz";
import type { InspectedModule } from "../inspect/inspect.ts";
import { vizDocument } from "../inspect/inspect.ts";
import { inspectFiles } from "./inspect-files.ts";

/** A machine with no states, events or fields; only its id varies. */
function machine(id: string): VizMachine {
  const emptyMachine: VizMachine = JSON.parse(
    `{"id":${JSON.stringify(id)},"initial":null,"regions":[],"maps":[],"actors":[],"states":[],"events":[],"outputs":[],"partOutputs":{},"context":null,"partContext":{},"edges":[],"fuzz":null,"runs":[]}`,
  );
  return emptyMachine;
}

/** Overlap bookkeeping shared by the calls of one test. */
interface Overlap {
  active: number;
  max: number;
}

/** An inspection that settles on the next macrotask with the given result, recording overlap. */
function settleLater(result: InspectedModule, overlap: Overlap) {
  return (): Promise<InspectedModule> => {
    overlap.active += 1;
    overlap.max = Math.max(overlap.max, overlap.active);
    return new Promise((resolve) => {
      setTimeout(() => {
        overlap.active -= 1;
        resolve(result);
      }, 0);
    });
  };
}

describe("inspectFiles", () => {
  test("keeps each file once, in UTF-16 code unit order, and inspects it as written", async () => {
    const calls: string[] = [];
    const result = await inspectFiles(["b.ts", "./a.ts", "a.ts", "Z.ts", "b.ts"], {
      inspect: (file) => {
        calls.push(file);
        return Promise.resolve({ machines: [], warnings: [] });
      },
    });
    expect({ calls, result }).toEqual({
      calls: ["./a.ts", "Z.ts", "a.ts", "b.ts"],
      result: {
        text: serializeViz(vizDocument([])),
        machineCount: 0,
        warnings: [],
        failed: [],
      },
    });
  });

  test("calls inspect for each file only after the previous call settled, never two at once", async () => {
    const tracker = { active: 0, max: 0 };
    const calls: string[] = [];
    const inspect = settleLater({ machines: [], warnings: [] }, tracker);
    const result = await inspectFiles(["c.ts", "a.ts", "b.ts"], {
      inspect: (file) => {
        calls.push(file);
        return inspect();
      },
    });
    expect({ calls, maxOverlap: tracker.max, machineCount: result.machineCount }).toEqual({
      calls: ["a.ts", "b.ts", "c.ts"],
      maxOverlap: 1,
      machineCount: 0,
    });
  });

  test("a file whose call throws or rejects goes to failed as the thrown value, and the next file is still inspected", async () => {
    const calls: string[] = [];
    const boom = new Error("boom");
    const result = await inspectFiles(["a.ts", "b.ts", "c.ts", "d.ts"], {
      inspect: (file) => {
        calls.push(file);
        switch (file) {
          case "a.ts":
            return JSON.parse("{");
          case "b.ts":
            return Promise.reject(boom);
          case "c.ts":
            return Promise.reject("nope");
          default:
            return Promise.resolve({ machines: [machine("delta")], warnings: [] });
        }
      },
    });
    expect({ calls, failed: result.failed, machineCount: result.machineCount }).toEqual({
      calls: ["a.ts", "b.ts", "c.ts", "d.ts"],
      failed: [
        { file: "a.ts", error: expect.any(SyntaxError) },
        { file: "b.ts", error: boom },
        { file: "c.ts", error: "nope" },
      ],
      machineCount: 1,
    });
  });

  test("machines of fulfilled calls are concatenated in sorted file order, and machineCount is their total", async () => {
    const result = await inspectFiles(["b.ts", "a.ts"], {
      inspect: (file) =>
        Promise.resolve(
          file === "a.ts"
            ? { machines: [machine("alpha")], warnings: [] }
            : { machines: [machine("beta"), machine("gamma")], warnings: [] },
        ),
    });
    expect({ text: result.text, machineCount: result.machineCount }).toEqual({
      text: serializeViz(vizDocument([machine("alpha"), machine("beta"), machine("gamma")])),
      machineCount: 3,
    });
  });

  test("warnings are each fulfilled call's warnings, as given, in call order; a failed call adds none and its machines are left out", async () => {
    const boom = new Error("boom");
    const result = await inspectFiles(["b.ts", "a.ts", "c.ts"], {
      inspect: (file) => {
        switch (file) {
          case "a.ts":
            return Promise.resolve({ machines: [machine("alpha")], warnings: ["alpha: w1"] });
          case "b.ts":
            return Promise.reject(boom);
          default:
            return Promise.resolve({ machines: [], warnings: ["c.ts: w2", "c.ts: w3"] });
        }
      },
    });
    expect(result).toEqual({
      text: serializeViz(vizDocument([machine("alpha")])),
      machineCount: 1,
      warnings: ["alpha: w1", "c.ts: w2", "c.ts: w3"],
      failed: [{ file: "b.ts", error: boom }],
    });
  });

  test("no files: the empty document's text, machineCount 0, no warnings, nothing failed, and inspect is never called", async () => {
    const calls: string[] = [];
    const result = await inspectFiles([], {
      inspect: (file) => {
        calls.push(file);
        return Promise.resolve({ machines: [], warnings: [] });
      },
    });
    expect({ calls, result }).toEqual({
      calls: [],
      result: {
        text: serializeViz(vizDocument([])),
        machineCount: 0,
        warnings: [],
        failed: [],
      },
    });
  });
});
