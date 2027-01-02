import { config } from "../config.ts";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "vite-plus/test";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { inspectModule } from "../inspect/inspect.ts";
import { recordRuns } from "./record.ts";
import { deadline } from "../fixtures/machine-values.ts";
import { normalizeRun } from "./runs.ts";
import type { FuzzTarget } from "../fuzz/run.ts";
import { VirtualClock } from "@mantaq/core";
import { Either } from "@mantaq/utils";
import { checkoutMachine } from "../../../../apps/docs/src/content/docs/checkout.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const PACKAGE = join(HERE, "../..");
const SCRATCH = mkdtempSync(join(PACKAGE, ".record-"));
afterAll(() => rmSync(SCRATCH, { recursive: true, force: true }));

function testFile(
  dir: string,
  body: string,
  { fixture, factory } = { fixture: join(HERE, "../fixtures/timed.ts"), factory: "timed" },
): string {
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, "a.test.ts"),
    `import { VirtualClock } from "@mantaq/core";
import { expect, test } from "vitest";
import { recordRuns } from ${JSON.stringify(join(HERE, "record.ts"))};
import { ${factory} } from ${JSON.stringify(fixture)};
const make = recordRuns(${factory});
${body}`,
  );
  return join(dir, "__runs__", "a.test.json");
}

/** The temp folder where the test files of one runs file leave their notes; see claims.ts. */
function claimFolder(runsFile: string): string {
  const user = process.getuid?.() ?? "user";
  const hash = createHash("sha256").update(runsFile).digest("hex");
  return join(tmpdir(), `mantaq-runs-1-${user}`, hash);
}

interface RunOptions {
  env?: Record<string, string>;
  /** Test files to run; none runs them all. */
  filters?: string[];
}

function run(dir: string, options: RunOptions = {}): { ok: boolean; output: string } {
  const result = spawnSync(
    join(PACKAGE, "node_modules/.bin/vp"),
    ["test", "run", "--root", dir, "--silent=false", ...(options.filters ?? [])],
    {
      cwd: PACKAGE,
      env: { ...process.env, CI: "", FORCE_COLOR: "0", NO_COLOR: "1", ...options.env },
      encoding: "utf8",
    },
  );
  // eslint-disable-next-line no-control-regex
  const plain = `${result.stdout}${result.stderr}`.replace(/\u001b\[[0-9;]*m/g, "");
  return { ok: result.status === 0, output: plain };
}

const PASSING = `
test("one", () => {
  const clock = VirtualClock();
  const { actor } = make.create({ clock });
  actor.send({ type: "start" });
  clock.advance(800);
  expect(actor.state.name).toBe("error");
});
test("fails", () => {
  const { actor } = make.create();
  actor.send({ type: "start" });
  expect(actor.state.name).toBe("idle");
});
test("two actors", () => {
  make.create();
  make.create().actor.send({ type: "start" });
});
`;

describe("recordRuns", () => {
  test("the fixture records itself into its committed file", () => {
    const committed = readFileSync(join(HERE, "../fixtures/__runs__/timed.test.json"), "utf8");
    const result = run(join(HERE, "../fixtures"), { env: { CI: "1" } });
    expect(result).toMatchObject({ ok: true });
    expect(committed).toContain('"times out"');
  });

  test("passing tests are recorded, a failed one is not, a second actor is numbered", () => {
    const dir = join(SCRATCH, "record");
    const file = testFile(dir, PASSING);
    run(dir, {});
    const recorded = JSON.parse(readFileSync(file, "utf8")) as {
      timed: { name: string; end: string }[];
    };
    expect(recorded.timed.map((each) => [each.name, each.end])).toEqual([
      ["one", "error"],
      ["two actors", "idle"],
      ["two actors #2", "waiting"],
    ]);
  });

  test("a second test with the same name is numbered, and the file is up to date with CI set", () => {
    const dir = join(SCRATCH, "same-name");
    const file = testFile(
      dir,
      `test("same", () => { make.create(); });
test("same", () => { make.create().actor.send({ type: "start" }); });`,
    );
    run(dir, {});
    const recorded = JSON.parse(readFileSync(file, "utf8")) as { timed: { name: string }[] };
    expect(recorded.timed.map((each) => each.name)).toEqual(["same", "same #2"]);
    expect(run(dir, { env: { CI: "1" } })).toMatchObject({ ok: true });
  });

  test("tests that run at the same time are not recorded and warn", () => {
    const dir = join(SCRATCH, "concurrent");
    const file = testFile(
      dir,
      `const later = () => new Promise((done) => setTimeout(done, 100));
test.concurrent("passes", async () => { make.create().actor.send({ type: "start" }); });
test.concurrent("fails", async () => { make.create(); await later(); throw new Error("no"); });`,
    );
    const result = run(dir, {});
    expect(result.output).toContain("tests that run at the same time are not recorded");
    expect(() => readFileSync(file, "utf8")).toThrow();
  });

  test("a payload that holds itself is not recorded and warns", () => {
    const dir = join(SCRATCH, "cyclic");
    const file = testFile(
      dir,
      `test("loop", () => {
  const payload = {};
  Object.assign(payload, { payload });
  make.create().actor.send({ type: "start", payload } as never);
});`,
    );
    expect(run(dir, {}).output).toContain('"loop" not recorded, payload is not JSON');
    expect(() => readFileSync(file, "utf8")).toThrow();
  });

  test.skipIf(!config.fullSweep)("with CI set a tampered file fails with a clear message", () => {
    const dir = join(SCRATCH, "tamper");
    const file = testFile(dir, PASSING);
    run(dir, {});
    writeFileSync(file, readFileSync(file, "utf8").replace('"one"', '"uno"'));
    const result = run(dir, { env: { CI: "1" } });
    expect(result.ok).toBe(false);
    expect(result.output).toContain("is out of date");
  });

  test.skipIf(!config.fullSweep)("a non-JSON payload is not recorded and warns", () => {
    const dir = join(SCRATCH, "payload");
    const file = testFile(
      dir,
      `test("loop", () => {
  const { actor } = make.create();
  actor.send({ type: "start", payload: 10n } as never);
});`,
    );
    const result = run(dir, {});
    expect(result.output).toContain('"loop" not recorded, payload is not JSON');
    expect(() => readFileSync(file, "utf8")).toThrow();
  });

  test.skipIf(!config.fullSweep)(
    "a factory called in beforeEach is recorded under the test's name",
    () => {
      const dir = join(SCRATCH, "hook");
      const file = testFile(
        dir,
        `import { beforeEach } from "vitest";
let actor: ReturnType<typeof make.create>;
beforeEach(() => { actor = make.create().actor; });
test("hooked", () => { actor.send({ type: "start" }); });`,
      );
      const result = run(dir, {});
      expect(result.ok).toBe(true);
      const recorded = JSON.parse(readFileSync(file, "utf8")) as { timed: { name: string }[] };
      expect(recorded.timed.map((each) => each.name)).toEqual(["hooked"]);
    },
  );

  // Not a flake: the first try fails on a counter, the second passes. The retry is the behaviour under test.
  test.skipIf(!config.fullSweep)("a retried test is recorded once under its plain name", () => {
    const dir = join(SCRATCH, "retry");
    const file = testFile(
      dir,
      // The retry is what this test checks: the first try fails on purpose.
      `let tries = 0;
test("passes on its second try", { retry: 2 }, () => {
  make.create().actor.send({ type: "start" });
  tries += 1;
  expect(tries).toBe(2);
});`,
    );
    run(dir, {});
    const recorded = JSON.parse(readFileSync(file, "utf8")) as { timed: { name: string }[] };
    expect(recorded.timed.map((each) => each.name)).toEqual(["passes on its second try"]);
  });

  test.skipIf(!config.fullSweep)(
    "a Map payload is not recorded and warns, an empty object is kept",
    () => {
      const dir = join(SCRATCH, "lossy");
      const file = testFile(
        dir,
        `test("map", () => { make.create().actor.send({ type: "start", payload: new Map() } as never); });
test("empty", () => { make.create().actor.send({ type: "start", payload: {} } as never); });`,
      );
      const result = run(dir, {});
      expect(result.output).toContain('"map" not recorded, payload is not JSON');
      const recorded = JSON.parse(readFileSync(file, "utf8")) as {
        timed: { name: string; steps: { payload: unknown }[] }[];
      };
      expect(recorded.timed.map((each) => each.name)).toEqual(["empty"]);
      expect(recorded.timed[0]?.steps[0]?.payload).toEqual({});
    },
  );

  test("an injected effect answer is recorded and replays to the same end", () => {
    const dir = join(SCRATCH, "answer");
    const file = testFile(
      dir,
      `test("card declined", async () => {
  const { actor } = make.create({ clock: VirtualClock() });
  actor.send({ type: "submitBasicInfo", payload: { email: "a@b.c", name: "Ann" } });
  actor.send({ type: "submitShipping", payload: { street: "1 Main", city: "Oslo", zip: "0150" } });
  actor.send({ type: "submitPayment", payload: { cardNumber: "4242" } });
  actor.inject({ type: "paymentFail", payload: { reason: "Card declined" } });
  await actor.settled();
  expect(actor.state.name).toBe("error");
});`,
      {
        fixture: join(EXAMPLE_ROOT, "apps/docs/src/content/docs/checkout.ts"),
        factory: "checkoutMachine",
      },
    );
    const ran = run(dir, {});
    expect(ran.ok).toBe(true);
    const recorded = JSON.parse(readFileSync(file, "utf8")) as {
      checkout: Parameters<typeof normalizeRun>[1][];
    };
    const walk = recorded.checkout.find((each) => each.name === "card declined");
    if (walk === undefined) throw new Error("card declined not recorded");
    expect(walk.end).toBe("error");
    expect(walk.steps).toHaveLength(4);
    expect(walk.steps.at(-1)).toEqual({
      kind: "event",
      event: "paymentFail",
      payload: { reason: "Card declined" },
    });
    expect(walk.steps.some((step) => step.kind === "event" && step.event === "paymentOk")).toBe(
      false,
    );
    const target: FuzzTarget = {
      id: "checkout",
      create: () => {
        const clock = VirtualClock();
        return { actor: checkoutMachine.create({ clock }).actor, clock };
      },
    };
    expect(normalizeRun(target, walk)).toEqual(Either.right(walk.steps));
  });

  test.skipIf(!config.fullSweep)("inspect shows the recorded runs on the fixture", async () => {
    const { machines } = await inspectModule(
      join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/timed.ts"),
      { load: (path) => import(path), fuzz: { iterations: 0 } },
    );
    expect(machines[0]?.runs.map((each) => each.name)).toEqual(["times out", "waits"]);
  });
});

describe("recordRuns replays a test that passes options", () => {
  const door = {
    fixture: join(HERE, "../fixtures/locked-door.ts"),
    factory: "lockedDoor",
  };
  const unlocked = `test("unlocked", () => { const { actor } = make.create({ clock: VirtualClock() }); actor.send({ type: "pushDoor" }); expect(actor.state.name).toBe("openedDoor"); });`;

  test.skipIf(!config.fullSweep)(
    "ends elsewhere on the defaults: the test fails and the run is not recorded",
    () => {
      const dir = join(SCRATCH, "replay-differs");
      const file = testFile(
        dir,
        `test("locked", () => { const { actor } = make.create({ clock: VirtualClock(), locked: true }); actor.send({ type: "pushDoor" }); expect(actor.state.name).toBe("lockedOut"); });
${unlocked}`,
        door,
      );
      const result = run(dir, {});
      expect(result.ok).toBe(false);
      expect(result.output).toContain(
        'recordRuns: run "locked" dropped: replays to openedDoor, the test ended in lockedOut.',
      );
      expect(result.output).toContain("This test passed: locked.");
      const recorded = JSON.parse(readFileSync(file, "utf8")) as {
        lockedDoor: { name: string }[];
      };
      expect(recorded.lockedDoor.map((each) => each.name)).toEqual(["unlocked"]);
    },
  );

  test.skipIf(!config.fullSweep)("same end on the defaults: recorded as today", () => {
    const dir = join(SCRATCH, "replay-same");
    const file = testFile(
      dir,
      `test("open", () => { const { actor } = make.create({ clock: VirtualClock(), locked: false }); actor.send({ type: "pushDoor" }); expect(actor.state.name).toBe("openedDoor"); });`,
      door,
    );
    expect(run(dir, {}).ok).toBe(true);
    expect(readFileSync(file, "utf8")).toContain('"open"');
  });
});

describe("recordRuns on a machine(...) value", () => {
  const timed = { fixture: join(HERE, "../fixtures/machine-values.ts"), factory: "deadline" };

  test.skipIf(!config.fullSweep)(
    "records the events and the clock advance from create({ clock }) and create()",
    () => {
      const dir = join(SCRATCH, "machine-value");
      const file = testFile(
        dir,
        `test("with a clock", () => {
  const clock = VirtualClock();
  const { actor } = make.create({ clock });
  actor.send({ type: "start" });
  clock.advance(800);
  expect(actor.state.name).toBe("error");
});
test("without one", () => {
  const { actor } = make.create();
  actor.send({ type: "start" });
  expect(actor.clock.now()).toBe(0);
  expect(actor.state.name).toBe("waiting");
});`,
        timed,
      );
      const result = run(dir, {});
      expect(result.ok).toBe(true);
      const recorded = JSON.parse(readFileSync(file, "utf8")) as {
        deadline: { name: string; end: string; steps: unknown[] }[];
      };
      expect(recorded.deadline.map((each) => [each.name, each.end])).toEqual([
        ["with a clock", "error"],
        ["without one", "waiting"],
      ]);
      expect(recorded.deadline[0]?.steps).toEqual([
        { kind: "event", event: "start", payload: {} },
        { kind: "advance", ms: 800 },
        { kind: "event", event: "expired", payload: {} },
      ]);
    },
  );

  test.skipIf(!config.fullSweep)(
    "a test that passes a port is replayed on create({ clock }) alone",
    () => {
      const dir = join(SCRATCH, "machine-port");
      const file = testFile(
        dir,
        `test("greets", () => {
  const { actor } = make.create({ greet: () => "yo" });
  expect(actor.context.greeting).toBe("yo");
  actor.send({ type: "wake" });
  expect(actor.state.name).toBe("awake");
});`,
        { fixture: join(HERE, "../fixtures/machine-values.ts"), factory: "sleeper" },
      );
      expect(run(dir, {}).ok).toBe(true);
      const recorded = JSON.parse(readFileSync(file, "utf8")) as { sleeper: { end: string }[] };
      expect(recorded.sleeper.map((each) => each.end)).toEqual(["awake"]);
    },
  );

  test.skipIf(!config.fullSweep)(
    "a run that only passes with the port is dropped, naming the port",
    () => {
      const dir = join(SCRATCH, "machine-gated");
      testFile(
        dir,
        `test("opens", () => {
  const { actor } = make.create({ open: true });
  actor.send({ type: "wake" });
  expect(actor.state.name).toBe("awake");
});`,
        { fixture: join(HERE, "../fixtures/machine-gated.ts"), factory: "gated" },
      );
      const result = run(dir, {});
      expect(result.output).toContain("This test passed: open.");
    },
  );

  test.skipIf(!config.fullSweep)("the wrapped machine keeps its id", () => {
    expect(recordRuns(deadline).id).toBe("deadline");
  });

  test.skipIf(!config.fullSweep)(
    "steps on the other machines the factory returns are recorded with their region",
    () => {
      const dir = join(SCRATCH, "parts");
      const file = testFile(
        dir,
        `test("pay", () => {
  const { actor, payment } = make.create();
  actor.send({ type: "PAY_CLICKED" });
  payment.send({ type: "CARD_CHARGED" });
});`,
        { fixture: join(HERE, "../fixtures/renamed-wire.ts"), factory: "renamedCheckout" },
      );
      const result = run(dir, {});
      expect(result.ok).toBe(true);
      const recorded = JSON.parse(readFileSync(file, "utf8")) as {
        renamedCheckout: { steps: { event: string; actor?: { region: string } }[] }[];
      };
      const steps = recorded.renamedCheckout[0]?.steps.map((each) => [
        each.event,
        each.actor?.region,
      ]);
      expect(steps).toContainEqual(["START", "payment"]);
      expect(steps).toContainEqual(["CARD_CHARGED", "payment"]);
      expect(steps?.[0]).toEqual(["PAY_CLICKED", undefined]);
    },
  );
});

const REMEMBERED = join(HERE, "../fixtures/remembered-ask.ts");

function declinesAfterClose(): string {
  return `
test("declines", () => {
  const clock = VirtualClock();
  const { actor } = make.create({ clock });
  actor.send({ type: "ask" });
  clock.advance(10);
  actor.send({ type: "close" });
  actor.send({ type: "answer", payload: { code: "a" } });
  expect(actor.state.name).toBe("declined");
});
test("closes", () => {
  const clock = VirtualClock();
  const { actor } = make.create({ clock });
  actor.send({ type: "ask" });
  clock.advance(10);
  actor.send({ type: "close" });
  expect(actor.state.name).toBe("closed");
});`;
}

describe("recordRuns plays the page's walk with effects held", () => {
  test.skipIf(!config.fullSweep)(
    "a walk that reads what an effect body wrote fails and is not recorded",
    () => {
      const dir = join(SCRATCH, "held-effect-variable");
      const file = testFile(dir, declinesAfterClose(), {
        fixture: REMEMBERED,
        factory: "rememberedAsk",
      });
      const result = run(dir, { env: { GITHUB_ACTIONS: "" } });
      const line = result.output.split("\n").find((each) => each.includes("recordRuns: run"));
      const text = readFileSync(file, "utf8");
      expect({
        ok: result.ok,
        message: line?.slice(line.indexOf("recordRuns:")),
        recordsOnlyCloses: text.includes('"closes"') && !text.includes('"declines"'),
      }).toEqual({
        ok: false,
        message:
          'recordRuns: run "declines" plays to sending on its board page, the test ended in declined. The page never runs an effect body: keep what a later step reads in context or a state payload, written by a handler, never in a variable an effect fills.',
        recordsOnlyCloses: true,
      });
    },
  );

  test.skipIf(!config.fullSweep)("the same walk with the code in context is recorded", () => {
    const dir = join(SCRATCH, "held-context");
    const file = testFile(dir, declinesAfterClose(), {
      fixture: REMEMBERED,
      factory: "rememberedAskInContext",
    });
    expect(run(dir, {}).ok).toBe(true);
    const text = readFileSync(file, "utf8");
    expect(text.includes('"closes"') && text.includes('"declines"')).toBe(true);
  });

  const goes = `test("goes", () => { make.create().actor.send({ type: "go" }); });`;
  const UNSTEADY = join(HERE, "../fixtures/unsteady.ts");

  test.skipIf(!config.fullSweep)(
    "a replay that ends elsewhere is the replay check's to report: the run is recorded",
    () => {
      const dir = join(SCRATCH, "held-replay-ends-elsewhere");
      const file = testFile(dir, goes, { fixture: UNSTEADY, factory: "unsteadyEnd" });
      expect(run(dir, {}).ok).toBe(true);
      expect(readFileSync(file, "utf8").includes('"goes"')).toBe(true);
    },
  );

  test.skipIf(!config.fullSweep)(
    "a factory that throws on the page's build does not fail the test",
    () => {
      const dir = join(SCRATCH, "held-factory-throws");
      const file = testFile(dir, goes, { fixture: UNSTEADY, factory: "unsteadyBuild" });
      expect(run(dir, {}).ok).toBe(true);
      expect(readFileSync(file, "utf8").includes('"goes"')).toBe(true);
    },
  );
});

describe("recordRuns with two test files that differ only in the extension", () => {
  const ADDS = `test("adds", () => { make.create().actor.send({ type: "start" }); });`;

  function sibling(dir: string, name: string, body: string): void {
    writeFileSync(
      join(dir, name),
      `import { VirtualClock } from "@mantaq/core";
import { describe, expect, test } from "vitest";
import { recordRuns } from ${JSON.stringify(join(HERE, "record.ts"))};
import { timed } from ${JSON.stringify(join(HERE, "../fixtures/timed.ts"))};
const make = recordRuns(timed);
${body}`,
    );
  }

  test("recording fails and names both files, with or without CI", () => {
    const dir = join(SCRATCH, "clash");
    mkdirSync(dir, { recursive: true });
    sibling(dir, "cart.test.ts", ADDS);
    sibling(dir, "cart.test.tsx", ADDS);
    const message =
      /"cart\.test\.tsx?" and "cart\.test\.tsx?" both record to __runs__\/cart\.test\.json/;
    const environments: Array<Record<string, string>> = [{}, { CI: "1" }];
    for (const env of environments) {
      const result = run(dir, env);
      expect(result.ok).toBe(false);
      expect(result.output).toMatch(message);
      expect(result.output).toContain("Rename one of the two test files");
      expect(result.output).not.toContain("is out of date");
    }
  });

  test("a compiled sibling, and one that does not use recordRuns, do not clash", () => {
    const dir = join(SCRATCH, "compiled-sibling");
    mkdirSync(dir, { recursive: true });
    sibling(dir, "cart.test.ts", ADDS);
    // A compiled copy that names recordRuns but records nothing.
    writeFileSync(
      join(dir, "cart.test.js"),
      `import { test } from "vitest";\n// compiled from recordRuns\ntest("compiled", () => {});\n`,
    );
    writeFileSync(
      join(dir, "cart.test.tsx"),
      `import { test } from "vitest"\n// recordRuns is used in cart.test.ts only\ntest("view", () => {});\n`,
    );
    expect(run(dir, {})).toMatchObject({ ok: true });
    const recorded = JSON.parse(readFileSync(join(dir, "__runs__", "cart.test.json"), "utf8")) as {
      timed: { name: string }[];
    };
    expect(recorded.timed.map((each) => each.name)).toEqual(["adds"]);
  });

  test("a hand-written .js with another title clashes, a compiled copy with the same title does not", () => {
    const differ = join(SCRATCH, "js-other-title");
    mkdirSync(differ, { recursive: true });
    sibling(differ, "cart.test.ts", ADDS);
    sibling(
      differ,
      "cart.test.js",
      `test("subtracts", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const other = run(differ, {});
    expect(other.ok).toBe(false);
    expect(other.output).toMatch(/"cart\.test\.(ts|js)" and "cart\.test\.(js|ts)" both record/);

    const same = join(SCRATCH, "js-same-title");
    mkdirSync(same, { recursive: true });
    sibling(same, "cart.test.ts", ADDS);
    sibling(same, "cart.test.js", ADDS);
    expect(run(same, {})).toMatchObject({ ok: true });
  });

  test("a title that only contains another title is not a match, so the .js clashes", () => {
    const dir = join(SCRATCH, "js-title-contains");
    mkdirSync(dir, { recursive: true });
    // cart.test.ts records "add" and also holds a test named "adds" that records nothing.
    sibling(
      dir,
      "cart.test.ts",
      `test("add", () => { make.create().actor.send({ type: "start" }); });\ntest("adds", () => {});`,
    );
    sibling(
      dir,
      "cart.test.js",
      `test("adds", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(/"cart\.test\.(ts|js)" and "cart\.test\.(js|ts)" both record/);
  });

  test("a title that holds ' > ' is matched whole, so the .js clashes", () => {
    const dir = join(SCRATCH, "js-title-arrow");
    mkdirSync(dir, { recursive: true });
    sibling(
      dir,
      "cart.test.ts",
      `test("stock > 0 allows add", () => { make.create().actor.send({ type: "start" }); });`,
    );
    sibling(
      dir,
      "cart.test.js",
      `test("stock > 0 allows remove", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(/"cart\.test\.(ts|js)" and "cart\.test\.(js|ts)" both record/);
  });

  test("a test nested in a describe is matched by its own title, so the .js clashes", () => {
    const dir = join(SCRATCH, "js-nested-title");
    mkdirSync(dir, { recursive: true });
    // The run is "Scenario: > adds"; its title is "adds", which the .js does not hold.
    sibling(
      dir,
      "cart.test.ts",
      `describe("Scenario:", () => { test("adds", () => { make.create().actor.send({ type: "start" }); }); });\ntest("subtracts", () => {});`,
    );
    sibling(
      dir,
      "cart.test.js",
      `test("subtracts", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(/"cart\.test\.(ts|js)" and "cart\.test\.(js|ts)" both record/);
  });

  const CLASH = /"cart\.test\.\w+" and "cart\.test\.\w+" both record to __runs__\/cart\.test\.json/;

  test("two sources that reach recordRuns through one helper clash, same title", () => {
    const dir = join(SCRATCH, "helper-clash");
    mkdirSync(dir, { recursive: true });
    const recordPath = JSON.stringify(join(HERE, "record.ts"));
    const fixturePath = JSON.stringify(join(HERE, "../fixtures/timed.ts"));
    writeFileSync(
      join(dir, "helper.ts"),
      `import { recordRuns } from ${recordPath};
import { timed } from ${fixturePath};
export const make = recordRuns(timed);
`,
    );
    const body = `import { test } from "vitest";\nimport { make } from "./helper.ts";\n${ADDS}\n`;
    writeFileSync(join(dir, "cart.test.ts"), body);
    writeFileSync(join(dir, "cart.test.tsx"), body);
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(CLASH);
    expect(result.output).toContain("Rename one of the two test files");
  });

  test("a .ts and a .js with titles that hold quotes clash", () => {
    const dir = join(SCRATCH, "js-quoted-titles");
    mkdirSync(dir, { recursive: true });
    sibling(
      dir,
      "cart.test.ts",
      `test("a\\"b", () => { make.create().actor.send({ type: "start" }); });`,
    );
    sibling(
      dir,
      "cart.test.js",
      `test("c\\"d", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(CLASH);
  });

  test("a .ts titled add that holds 'remove' as a literal clashes with a .js titled remove", () => {
    const dir = join(SCRATCH, "js-literal-title");
    mkdirSync(dir, { recursive: true });
    sibling(
      dir,
      "cart.test.ts",
      `test("add", () => { make.create().actor.send({ type: "start" }); const name = "remove"; });`,
    );
    sibling(
      dir,
      "cart.test.js",
      `test("remove", () => { make.create().actor.send({ type: "start" }); const name = "add"; });`,
    );
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(CLASH);
  });

  test("a .ts and a .js with the same title and different steps clash", () => {
    const dir = join(SCRATCH, "js-different-steps");
    mkdirSync(dir, { recursive: true });
    sibling(dir, "cart.test.ts", ADDS);
    sibling(dir, "cart.test.js", `test("adds", () => { make.create(); });`);
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(CLASH);
  });

  test("a .ts and a .js with other titles in one call: the file keeps one whole file's runs", () => {
    const dir = join(SCRATCH, "js-one-call-whole");
    mkdirSync(dir, { recursive: true });
    sibling(
      dir,
      "cart.test.ts",
      `${ADDS}\ntest("adds again", () => { make.create().actor.send({ type: "start" }); });`,
    );
    sibling(
      dir,
      "cart.test.js",
      `test("removes", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(CLASH);
    const recorded: { timed: { name: string }[] } = JSON.parse(
      readFileSync(join(dir, "__runs__", "cart.test.json"), "utf8"),
    );
    const names: string[] = [];
    for (const each of recorded.timed) names.push(each.name);
    expect([["adds", "adds again"], ["removes"]]).toContainEqual(names);
  });

  test("a .js with only some of the .ts tests, recorded last, leaves the whole runs in the file", () => {
    const dir = join(SCRATCH, "js-some-titles");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, "__runs__", "cart.test.json");
    const again = ADDS.replace("adds", "adds again");
    sibling(dir, "cart.test.ts", `${ADDS}\n${again}`);
    const target = JSON.stringify(file);
    // The .js records once the .ts has written both runs; a missing write fails the poll, never passes.
    sibling(
      dir,
      "cart.test.js",
      `import { existsSync, readFileSync } from "node:fs";
test("adds", async () => {
  const written = () => (existsSync(${target}) ? readFileSync(${target}, "utf8") : "");
  await expect.poll(written, { timeout: 4000 }).toContain("adds again");
  make.create().actor.send({ type: "start" });
});`,
    );
    const result = run(dir, {});
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(CLASH);
    const recorded = JSON.parse(readFileSync(file, "utf8"));
    expect(recorded.timed.map((each: { name: string }) => each.name)).toEqual([
      "adds",
      "adds again",
    ]);
  });

  test("with CI set, a .ts and a .js with other titles in one call clash once both have ended", () => {
    const dir = join(SCRATCH, "js-one-call-ci");
    mkdirSync(dir, { recursive: true });
    sibling(
      dir,
      "cart.test.ts",
      `${ADDS}\ntest("adds again", () => { make.create().actor.send({ type: "start" }); });`,
    );
    sibling(
      dir,
      "cart.test.js",
      `test("removes", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const result = run(dir, { env: { CI: "1" } });
    expect(result.ok).toBe(false);
    expect(result.output).toMatch(CLASH);
  });

  test("a source deleted since its note is not a clash, so a renamed source passes", () => {
    const dir = join(SCRATCH, "deleted-source");
    mkdirSync(dir, { recursive: true });
    sibling(dir, "cart.test.ts", ADDS);
    expect(run(dir, {})).toMatchObject({ ok: true });
    rmSync(join(dir, "cart.test.ts"));
    sibling(dir, "cart.test.tsx", ADDS);
    expect(run(dir, {})).toMatchObject({ ok: true });
  });

  test("a note that is not JSON is skipped, not a clash", () => {
    const dir = join(SCRATCH, "unreadable-note");
    mkdirSync(dir, { recursive: true });
    sibling(dir, "cart.test.ts", ADDS);
    expect(run(dir, {})).toMatchObject({ ok: true });
    const folder = claimFolder(join(dir, "__runs__", "cart.test.json"));
    writeFileSync(join(folder, "cart.test.tsx"), "not json");
    expect(run(dir, {})).toMatchObject({ ok: true });
  });

  test("a source run alone passes; adding a .tsx later fails and keeps one whole run", () => {
    const dir = join(SCRATCH, "separate-calls");
    mkdirSync(dir, { recursive: true });
    sibling(dir, "cart.test.ts", ADDS);
    expect(run(dir, {})).toMatchObject({ ok: true });
    sibling(
      dir,
      "cart.test.tsx",
      `test("removes", () => { make.create().actor.send({ type: "start" }); });`,
    );
    const second = run(dir, {});
    expect(second.ok).toBe(false);
    expect(second.output).toMatch(CLASH);
    const recorded = JSON.parse(readFileSync(join(dir, "__runs__", "cart.test.json"), "utf8")) as {
      timed: { name: string }[];
    };
    // Both files record again in one call, so which claimed first is worker timing: either whole run may stay.
    const names: string[] = [];
    for (const each of recorded.timed) names.push(each.name);
    expect([["adds"], ["removes"]]).toContainEqual(names);
  });

  test("a .ts run in one call and a differing .js run alone later passes", () => {
    const dir = join(SCRATCH, "separate-calls-js");
    mkdirSync(dir, { recursive: true });
    sibling(dir, "cart.test.ts", ADDS);
    expect(run(dir, {})).toMatchObject({ ok: true });
    sibling(
      dir,
      "cart.test.js",
      `test("removes", () => { make.create().actor.send({ type: "start" }); });`,
    );
    expect(run(dir, { filters: ["cart.test.js"] })).toMatchObject({ ok: true });
  });
});
