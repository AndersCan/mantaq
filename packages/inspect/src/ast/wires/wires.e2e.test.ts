import { config } from "../../config.ts";
import { receiverMachine } from "../../fixtures/wired/receiver.ts";
import { sender as senderMachine } from "../../fixtures/wired/sender.ts";
import { inspectModule } from "../../inspect/inspect.ts";
import { duo as duoMachine } from "../../fixtures/wired-unheard/duo.ts";
import { sketchDraft as sketchMachine } from "../../fixtures/wired/sketch.ts";
import { scanAppCode } from "./wires.ts";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";

const DIR = join(import.meta.dirname, "..", "..", "fixtures", "wired");
const ROOT = join(import.meta.dirname, "..", "..", "fixtures");

/**
 * A scratch app dir outside the package: another test's TypeScript scan reads
 * every file under the fixtures' tsconfig, so a file written there mid-run
 * changes which machines it finds run and heard.
 */
function scratch(extendsConfig: string): string {
  const dir = mkdtempSync(join(tmpdir(), "wires-"));
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ extends: extendsConfig, include: ["."] }),
  );
  return dir;
}

const files = ["sender.ts", "receiver.ts"].map((name) => join(DIR, name));
const sketch = join(DIR, "sketch.ts");

async function machines() {
  const sender = await inspectModule(files[0] ?? "", {
    load: () => Promise.resolve({ sender: senderMachine }),
    fuzz: false,
  });
  const receiver = await inspectModule(files[1] ?? "", {
    load: () => Promise.resolve({ receiverMachine }),
    fuzz: false,
  });
  return [...sender.machines, ...receiver.machines];
}

describe("scanAppCode", () => {
  test("an export is listed only when it has a create and an id of a known machine", async () => {
    const dir = scratch(join(DIR, "tsconfig.json"));
    try {
      writeFileSync(
        join(dir, "lookalikes.ts"),
        'export const noCreate = { id: "sketch" } as const;\nexport const unknown = { id: "nope", create: () => 1 } as const;\n',
      );
      const sketched = await inspectModule(sketch, {
        load: () => Promise.resolve({ sketchDraft: sketchMachine }),
        fuzz: false,
      });
      const scanned = scanAppCode({
        root: ROOT,
        files: [join(dir, "lookalikes.ts")],
        machines: sketched.machines,
      });
      expect(scanned.notRun).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test.skipIf(!config.fullSweep)("a factory passed as a value counts as run", async () => {
    const dir = scratch(join(DIR, "tsconfig.json"));
    try {
      writeFileSync(
        join(dir, "use.ts"),
        `import { sketchDraft as make } from ${JSON.stringify(sketch)};\nexport const list = [1].map(() => make.create());\n`,
      );
      const sketched = await inspectModule(sketch, {
        load: () => Promise.resolve({ sketchDraft: sketchMachine }),
        fuzz: false,
      });
      const scanned = scanAppCode({
        root: ROOT,
        files: [sketch, join(dir, "use.ts")],
        machines: sketched.machines,
      });
      expect(scanned.notRun).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("scanAppCode unheard outputs", () => {
  const UNHEARD = join(ROOT, "wired-unheard");
  const duo = join(UNHEARD, "duo.ts");
  const header = `import { duo } from ${JSON.stringify(duo)};\nconst { actor } = duo.create();\nfunction note(): void {}\n`;

  async function unheardWith(listeners?: string) {
    const dir = scratch(join(UNHEARD, "tsconfig.json"));
    try {
      if (listeners !== undefined) writeFileSync(join(dir, "use.ts"), header + listeners);
      const duoed = await inspectModule(duo, {
        load: () => Promise.resolve({ duo: duoMachine }),
        fuzz: false,
      });
      const used = listeners === undefined ? [] : [join(dir, "use.ts")];
      return scanAppCode({ root: ROOT, files: [duo, ...used], machines: duoed.machines });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test.skipIf(!config.fullSweep)(
    "a machine no app code runs gets a not-run entry and no unheard entry",
    async () => {
      const scanned = await unheardWith();
      expect(scanned.notRun.map((each) => each.id)).toEqual(["duo"]);
      expect(scanned.unheard).toEqual([]);
    },
  );

  test.skipIf(!config.fullSweep)("a change listener hears no output", async () => {
    const scanned = await unheardWith('actor.on("change", { fn: () => note() });\n');
    expect(scanned.unheard).toEqual([{ id: "duo", outputs: ["a", "b"] }]);
  });

  test.skipIf(!config.fullSweep)("outputs named in two listeners are both heard", async () => {
    const scanned = await unheardWith(
      'actor.on("output", { fn: (e) => { if (e.type === "a") note(); } });\n' +
        'actor.on("output", { fn: (e) => { if (e.type === "b") note(); } });\n',
    );
    expect(scanned.unheard).toEqual([]);
  });

  test.skipIf(!config.fullSweep)(
    "one listener naming one output leaves the other unheard",
    async () => {
      const scanned = await unheardWith(
        'actor.on("output", { fn: (e) => { if (e.type === "a") note(); } });\n',
      );
      expect(scanned.unheard).toEqual([{ id: "duo", outputs: ["b"] }]);
    },
  );

  test.skipIf(!config.fullSweep)(
    "a comparison on a value that is not .type names no output",
    async () => {
      const scanned = await unheardWith(
        'actor.on("output", { fn: (e) => { const kind: string = e.type; if (kind === "a") note(); } });\n',
      );
      expect(scanned.unheard).toEqual([]);
    },
  );

  test.skipIf(!config.fullSweep)(
    "a listener that checks no output by name hears all of them",
    async () => {
      const scanned = await unheardWith('actor.on("output", { fn: () => note() });\n');
      expect(scanned.unheard).toEqual([]);
    },
  );

  test.skipIf(!config.fullSweep)(
    "an early-return type guard hears only the output it lets through",
    async () => {
      const scanned = await unheardWith(
        'actor.on("output", { fn: (e) => { if (e.type !== "a") return; note(); } });\n',
      );
      expect(scanned.unheard).toEqual([{ id: "duo", outputs: ["b"] }]);
    },
  );

  test.skipIf(!config.fullSweep).each([
    ["a throw guard", 'if (e.type !== "a") throw new Error("no"); note();', ["b"]],
    ["a guard with an else", 'if (e.type !== "a") return; else note();', []],
    ["a guard with an empty block", 'if (e.type !== "a") {} note();', []],
    ["a guard on a literal that is no output", 'if (e.type !== "zzz") return; note();', []],
    [
      "a guard nested under another condition",
      'if (e.ok) { if (e.type !== "a") return; } note();',
      [],
    ],
    ["a guard whose return carries a value", 'if (e.type !== "a") return forward(e); note();', []],
    [
      "an equality guard is a plain check, not an early return",
      'if (e.type === "a") return; note();',
      ["b"],
    ],
    ["a guard on another property", 'if (e.kind !== "a") return; note();', []],
    ["a guard against an event's type", "if (e.type !== known.type) return; note();", ["b"]],
    ["a guard in a block that returns", 'if (e.type !== "a") { return; } note();', ["b"]],
  ])("early-return: %s", async (_name, body, unheard) => {
    const scanned = await unheardWith(
      `const known = { type: "a" } as const;\nfunction forward(e: unknown): void {}\nactor.on("output", { fn: (e) => { ${body} } });\n`,
    );
    expect(scanned.unheard).toEqual(unheard.map((output) => ({ id: "duo", outputs: [output] })));
  });

  test.skipIf(!config.fullSweep)("a checked if with an else hears every output", async () => {
    const scanned = await unheardWith(
      'actor.on("output", { fn: (e) => { if (e.type === "a") note(); else note(); } });\n',
    );
    expect(scanned.unheard).toEqual([]);
  });
});

describe("scanAppCode wires", () => {
  test("an early-return type guard names the output the listener hears", async () => {
    const dir = scratch(join(ROOT, "wired-edges", "tsconfig.json"));
    try {
      const file = join(dir, "listen.ts");
      writeFileSync(
        file,
        `import { receiverActor, take } from ${JSON.stringify(join(DIR, "receiver.ts"))};\nimport { senderActor } from ${JSON.stringify(join(DIR, "sender.ts"))};\nsenderActor.on("output", {\n  fn: (e: { type: string }) => {\n    if (e.type !== "handedOver") return;\n    receiverActor.send(take.create());\n  },\n});\n`,
      );
      const found = scanAppCode({ root: ROOT, files: [file], machines: await machines() }).wires;
      expect(found.map((wire) => wire.trigger)).toEqual(["handedOver"]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  const send = "receiverActor.send(take.create());";
  test.skipIf(!config.fullSweep).each([
    [
      "a guard before a send names the output",
      `if (e.type !== "handedOver") return;\n    ${send}`,
      "handedOver",
    ],
    [
      "a guard after a send does not",
      `${send}\n    if (e.type !== "handedOver") return;`,
      "output",
    ],
    ["a guard on a non-output does not", `if (e.type !== "zzz") return;\n    ${send}`, "output"],
    [
      "a guard with an else does not",
      `if (e.type !== "handedOver") return; else note();\n    ${send}`,
      "output",
    ],
    [
      "a guard with a throwing send does not",
      `if (e.type !== "handedOver") throw ${send}`,
      "output",
    ],
    ["an equality guard does not", `if (e.type === "handedOver") return;\n    ${send}`, "output"],
    [
      "a guard on another property does not",
      `if (e.kind !== "handedOver") return;\n    ${send}`,
      "output",
    ],
    [
      "a guard that contains the send does not",
      `if (e.type !== "handedOver") return void ${send}`,
      "output",
    ],
    [
      "a guard whose return carries a value does not",
      `if (e.type !== "handedOver") return note();\n    ${send}`,
      "output",
    ],
    [
      "a guard in an enclosing block names the output",
      `if (e.ok) {\n    if (e.type !== "handedOver") return;\n    ${send}\n    }`,
      "handedOver",
    ],
    [
      "a guard names a send in a later nested function",
      `if (e.type !== "handedOver") return;\n    const later = () => ${send}\n    later();`,
      "handedOver",
    ],
  ])("early-return trigger: %s", async (_name, body, trigger) => {
    const dir = scratch(join(ROOT, "wired-edges", "tsconfig.json"));
    try {
      const file = join(dir, "listen.ts");
      writeFileSync(
        file,
        `import { receiverActor, take } from ${JSON.stringify(join(DIR, "receiver.ts"))};\nimport { senderActor } from ${JSON.stringify(join(DIR, "sender.ts"))};\nconst note = () => {};\nsenderActor.on("output", {\n  fn: (e: { type: string }) => {\n    ${body}\n  },\n});\n`,
      );
      const found = scanAppCode({ root: ROOT, files: [file], machines: await machines() }).wires;
      expect([...new Set(found.map((wire) => wire.trigger))]).toEqual([trigger]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("ignores listeners in test files", async () => {
    const dir = scratch(join(ROOT, "wired-edges", "tsconfig.json"));
    try {
      const file = join(dir, "listen.test.ts");
      writeFileSync(
        file,
        `import { receiverActor, take } from ${JSON.stringify(join(DIR, "receiver.ts"))};\nimport { senderActor } from ${JSON.stringify(join(DIR, "sender.ts"))};\nsenderActor.on("change", { fn: () => receiverActor.send(take.create()) });\n`,
      );
      expect(scanAppCode({ root: ROOT, files: [file], machines: await machines() }).wires).toEqual(
        [],
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
