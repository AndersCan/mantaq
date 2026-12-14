import { receiverMachine } from "../../fixtures/wired/receiver.ts";
import { sender as senderMachine } from "../../fixtures/wired/sender.ts";
import { inspectModule } from "../../inspect/inspect.ts";
import { quiet as quietMachine } from "../../fixtures/wired/quiet.ts";
import { sketchDraft as sketchMachine } from "../../fixtures/wired/sketch.ts";
import { scanAppCode } from "./wires.ts";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, test } from "vite-plus/test";

const DIR = join(import.meta.dirname, "..", "..", "fixtures", "wired");
const ROOT = join(import.meta.dirname, "..", "..", "fixtures");

const files = ["sender.ts", "receiver.ts"].map((name) => join(DIR, name));
const sketch = join(DIR, "sketch.ts");
const quiet = join(DIR, "quiet.ts");

async function machines() {
  const sender = await inspectModule(files[0] ?? "", {
    load: async () => ({ sender: senderMachine }),
    fuzz: false,
  });
  const receiver = await inspectModule(files[1] ?? "", {
    load: async () => ({ receiverMachine }),
    fuzz: false,
  });
  return [...sender.machines, ...receiver.machines];
}

function lineOf(text: string): number {
  const lines = readLines();
  return lines.findIndex((line) => line.includes(text)) + 1;
}

function readLines(): string[] {
  return ts.sys.readFile(join(DIR, "wire.ts"))?.split("\n") ?? [];
}

describe("scanAppCode", () => {
  test("lists the machine only a test and a type use mention, and keeps the wires", async () => {
    const sketched = await inspectModule(sketch, {
      load: async () => ({ sketchDraft: sketchMachine }),
      fuzz: false,
    });
    const all = [...(await machines()), ...sketched.machines];
    const scanned = scanAppCode({ root: ROOT, files: [...files, sketch], machines: all });
    expect(scanned.notRun).toEqual([
      { id: "sketch", factory: "sketchDraft", file: "wired/sketch.ts" },
    ]);
    expect(scanned.wires).toEqual(scanAppCode({ root: ROOT, files, machines: all }).wires);
    expect(scanned.wires).toHaveLength(3);
  });

  test("lists the output no listener hears, hearing every output of an unguarded listener", async () => {
    const sketched = await inspectModule(sketch, {
      load: async () => ({ sketchDraft: sketchMachine }),
      fuzz: false,
    });
    const quieted = await inspectModule(quiet, {
      load: async () => ({ quiet: quietMachine }),
      fuzz: false,
    });
    const all = [...(await machines()), ...sketched.machines, ...quieted.machines];
    const scanned = scanAppCode({ root: ROOT, files: [...files, sketch, quiet], machines: all });
    expect(scanned.unheard).toEqual([{ id: "quiet", outputs: ["unheard"] }]);
    expect(scanned.notRun).toEqual([
      { id: "sketch", factory: "sketchDraft", file: "wired/sketch.ts" },
    ]);
    expect(scanned.wires).toHaveLength(3);
  });
});

describe("scanAppCode wires", () => {
  test("finds the guarded, two-hop change and typed-parameter connections between two machines", async () => {
    const found = scanAppCode({ root: ROOT, files, machines: await machines() }).wires;
    const base = { from: "sender", to: "receiver" };
    expect(found).toEqual(
      [
        {
          ...base,
          trigger: "handedOver",
          event: "take",
          at: `wired/wire.ts:${lineOf("receiver.take();")}`,
        },
        {
          ...base,
          trigger: "change",
          event: "poke",
          at: `wired/wire.ts:${lineOf('senderActor.on("change"')}`,
        },
        {
          ...base,
          trigger: "output",
          event: "take",
          at: `wired/wire.ts:${lineOf("r.send(take.create())")}`,
        },
      ].sort((a, b) => JSON.stringify([a.at]).localeCompare(JSON.stringify([b.at]))),
    );
  });

  test("returns no wires when the receiver is not in the machine list", async () => {
    const only = (await machines()).filter((machine) => machine.id !== "receiver");
    expect(scanAppCode({ root: ROOT, files, machines: only }).wires).toEqual([]);
  });

  test("prefers the machine whose inputs equal the actor's over one that also handles more", async () => {
    const all = await machines();
    const wider = all
      .filter((machine) => machine.id === "receiver")
      .map((machine) => ({
        ...machine,
        id: "wider",
        events: [...machine.events, { id: "extra", internal: false, doc: null, payload: null }],
      }));
    const found = scanAppCode({ root: ROOT, files, machines: [...all, ...wider] }).wires;
    expect(found.map((wire) => wire.to)).toEqual(["receiver", "receiver", "receiver"]);
  });

  test("skips sends more than two calls away, mutual recursion, self wires and the else branch", async () => {
    const edges = join(ROOT, "wired-edges", "edges.ts");
    const found = scanAppCode({ root: ROOT, files: [edges], machines: await machines() }).wires;
    const text = ts.sys.readFile(edges)?.split("\n") ?? [];
    const at = (needle: string, nth: number) =>
      `wired-edges/edges.ts:${text.flatMap((line, index) => (line.includes(needle) ? [index + 1] : []))[nth]}`;
    const send = "receiverActor.send(take.create());";
    expect(found).toEqual(
      [
        {
          from: "sender",
          to: "receiver",
          trigger: "change",
          event: "take",
          at: at(`senderActor.on("change"`, 0),
        },
        { from: "sender", to: "receiver", trigger: "output", event: "take", at: at(send, 3) },
        {
          from: "sender",
          to: "receiver",
          trigger: "output",
          event: "take",
          at: at("probe()) {", 0),
        },
        { from: "sender", to: "receiver", trigger: "output", event: "take", at: at(send, 4) },
      ].sort((a, b) => a.at.localeCompare(b.at)),
    );
  });

  test("resolves a receiver whose inputs are a strict superset of the actor's", async () => {
    const wider = (await machines()).map((machine) =>
      machine.id === "receiver"
        ? {
            ...machine,
            id: "wider",
            events: [...machine.events, { id: "extra", internal: false, doc: null, payload: null }],
          }
        : machine,
    );
    const found = scanAppCode({ root: ROOT, files, machines: wider }).wires;
    expect(found.map((wire) => wire.to)).toEqual(["wider", "wider", "wider"]);
  });
});
