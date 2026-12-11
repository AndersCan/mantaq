import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { onOutput, withTimeout } from "@mantaq/sugar";
import type { VizStep } from "@mantaq/viz";
import { Either } from "@mantaq/utils";
import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { checkout as checkoutAfterTimer } from "../fixtures/lost-after-timer.ts";
import { renamedCheckout } from "../fixtures/renamed-wire.ts";
import { timed as timedMachine } from "../fixtures/timed.ts";
import { inspect, inspectModule } from "../inspect/inspect.ts";
import { recordedSteps, replaySteps } from "../live-page/replay.ts";
import { foundSteps, heldSteps, normalizeRun, readRuns } from "./runs.ts";
import type { FuzzTarget } from "../fuzz/run.ts";

const FIXTURES = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures");

const timed: FuzzTarget = {
  id: "timed",
  create: () => {
    const clock = VirtualClock();
    return { actor: timedMachine.create({ clock }).actor, clock };
  },
};

const start = { kind: "event" as const, event: "start", payload: {} };
const expired = { kind: "event" as const, event: "expired", payload: {} };
const advance = { kind: "advance" as const, ms: 800 };

const renamed: FuzzTarget = {
  id: "renamedCheckout",
  create: () => {
    const clock = VirtualClock();
    const made = renamedCheckout.create({ clock });
    return { actor: made.actor, clock, made };
  },
};

describe("normalizeRun on a factory that returns other machines", () => {
  const click = { kind: "event" as const, event: "PAY_CLICKED", payload: null };
  const payment = { region: "payment" };
  const cascaded = { kind: "event" as const, event: "START", payload: null, actor: payment };
  const charged = { kind: "event" as const, event: "CARD_CHARGED", payload: null, actor: payment };

  test("a step a wire already delivered is dropped, one the test made is kept", () => {
    const result = normalizeRun(renamed, {
      name: "t",
      end: "paid",
      steps: [click, cascaded, charged],
    });
    expect(result).toEqual(Either.right([click, charged]));
  });

  test("a part step the test makes twice is kept twice", () => {
    const closed = { kind: "event" as const, event: "ORDER_CLOSED", payload: null, actor: payment };
    const result = normalizeRun(renamed, { name: "t", end: "browsing", steps: [closed, closed] });
    expect(result).toEqual(Either.right([closed, closed]));
  });

  test("only the step right before a part step can have delivered it", () => {
    const result = normalizeRun(renamed, {
      name: "t",
      end: "paid",
      steps: [click, charged, cascaded],
    });
    expect(result).toEqual(Either.right([click, charged, cascaded]));
  });

  test("a step on a part with nothing before it to deliver it is kept", () => {
    const result = normalizeRun(renamed, { name: "t", end: "browsing", steps: [cascaded] });
    expect(result).toEqual(Either.right([cascaded]));
  });

  test("the recorded run seeds the wire into fuzz messages with no iterations", () => {
    const { machine } = inspect({
      machine: renamedCheckout,
      fuzz: { seed: 1, iterations: 1 },
      tests: [{ name: "pay", steps: [click, charged] }],
    });
    expect(machine.fuzz?.messages).toContainEqual(
      expect.objectContaining({ from: "waitingForPayment", event: "START", to: "payment.ready" }),
    );
  });
});

describe("normalizeRun", () => {
  test("a timer's internal event is dropped: the advance reproduces it", () => {
    const result = normalizeRun(timed, {
      name: "t",
      end: "error",
      steps: [start, advance, expired],
    });
    expect(result).toEqual(Either.right([start, advance]));
  });

  test("an internal event the replay did not produce is kept", () => {
    const result = normalizeRun(timed, { name: "t", end: "error", steps: [start, expired] });
    expect(result).toEqual(Either.right([start, expired]));
  });

  test("a replay that ends elsewhere is left with the reason", () => {
    const result = normalizeRun(timed, { name: "t", end: "error", steps: [start] });
    expect(result[0]).toMatch(
      /^replays to waiting, the test ended in error\. The page builds the actor with only a VirtualClock/,
    );
  });
});

describe("readRuns", () => {
  test("merges the sidecars of a directory by machine id", () => {
    const { runs } = readRuns(FIXTURES);
    expect(runs["timed"]?.map((run) => run.name)).toEqual(["times out", "waits"]);
  });

  test("no __runs__ folder: nothing", () => {
    expect(readRuns(join(FIXTURES, "nowhere"))).toEqual({ runs: {}, warnings: [] });
  });
});

describe("inspectModule with recorded runs", () => {
  test("sidecar runs become machine.runs and fill `tested`", async () => {
    const file = join(FIXTURES, "timed.ts");
    const { machines, warnings } = await inspectModule(file, {
      load: (path) => import(path),
      fuzz: { iterations: 0 },
    });
    expect(warnings).toEqual([]);
    expect(machines[0]?.runs).toEqual([
      { name: "times out", steps: [start, advance, expired] },
      { name: "waits", steps: [start] },
    ]);
    const edge = machines[0]?.edges.find((each) => each.event === "start");
    expect(edge?.tested).toEqual({ hits: 2 });
  });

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

  test("the same runs and seed give the same document", async () => {
    const options = { load: (path: string) => import(path), fuzz: { iterations: 50, seed: 7 } };
    const file = join(FIXTURES, "timed.ts");
    const first = await inspectModule(file, options);
    const second = await inspectModule(file, options);
    expect(second.machines).toEqual(first.machines);
  });
});

describe("recorded runs that cannot be trusted", () => {
  const load = (path: string) => import(path);

  test("an unknown event drops the run with a warning", async () => {
    const sidecar = JSON.stringify({
      retry: [
        {
          name: "stale",
          end: "idle",
          steps: [{ kind: "event", event: "nonexistent", payload: null }],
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
    expect(result.warnings.join("\n")).toContain('run "stale" dropped');
  });

  test("a negative advance is malformed and warned about", () => {
    const dir = mkdtempSync(join(tmpdir(), "runs-"));
    mkdirSync(join(dir, "__runs__"));
    writeFileSync(
      join(dir, "__runs__", "a.json"),
      JSON.stringify({ m: [{ name: "x", end: "idle", steps: [{ kind: "advance", ms: -5 }] }] }),
    );
    const { runs, warnings } = readRuns(dir);
    expect(runs["m"]).toEqual([]);
    expect(warnings).toEqual(['__runs__/a.json: 1 malformed run(s) for "m" ignored']);
  });

  test("corrupt JSON is warned about", () => {
    const dir = mkdtempSync(join(tmpdir(), "runs-"));
    mkdirSync(join(dir, "__runs__"));
    writeFileSync(join(dir, "__runs__", "a.json"), "{nope");
    expect(readRuns(dir).warnings).toEqual(["__runs__/a.json: not a JSON object, ignored"]);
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
    expect(result.warnings).toContain(
      `timed: run "wrong" dropped: replays to waiting, the test ended in error. The page builds the actor with only a VirtualClock; a test that passes other options can end elsewhere. Build this test's actor with only the clock, or give the factory defaults that act like those options.`,
    );
  });

  test("an actor instance is not a machine: it is left untouched and its runs are not shown", async () => {
    const file = join(FIXTURES, "instance.ts");
    const exported = await import(file);
    const before = exported.retry.state.name;
    const result = await inspectModule(file, { load });
    expect(exported.retry.state.name).toBe(before);
    expect(result.machines).toEqual([]);
    expect(result.warnings).toEqual([`${file}: no exported machine(...) found`]);
  });
});

interface Chain {
  /** The state whose entry arms the 500 ms timer. */
  timerIn: "a" | "b";
}

function chainActor(options: Chain, clock: VirtualClock) {
  const goEvent = event("go")();
  const nextEvent = event("next")();
  const a = state("a")();
  const b = state("b")();
  const c = state("c")();
  return Actor({
    inputs: [goEvent],
    internal: [nextEvent],
    states: [a, b, c],
    initial: a,
    clock,
    setup: (m) => {
      m.state(a)
        .on(goEvent, { to: [b], handler: () => ({ state: b }) })
        .on(nextEvent, { to: [c], handler: () => ({ state: c }) });
      m.state(b).on(nextEvent, { to: [c], handler: () => ({ state: c }) });
      m.state(options.timerIn === "a" ? a : b).effect({
        name: "timer",
        sends: [nextEvent],
        fn: (input) => withTimeout(500, { input, event: () => nextEvent.create() }),
      });
    },
  });
}

function chain(options: Chain): FuzzTarget {
  return {
    id: "chain",
    create: () => {
      const clock = VirtualClock();
      return { actor: chainActor(options, clock), clock };
    },
  };
}

/** The chain as a second machine the factory returns next to a root of its own. */
function chainBeside(options: Chain): FuzzTarget {
  return {
    id: "beside",
    create: () => {
      const clock = VirtualClock();
      const actor = chainActor({ timerIn: "a" }, clock);
      return { actor, clock, made: { actor, other: chainActor(options, clock) } };
    },
  };
}

/** `go` emits `next` from its handler, with no effect. */
function emitter(): FuzzTarget {
  const goEvent = event("go")();
  const nextEvent = event("next")();
  const a = state("a")();
  const b = state("b")();
  const c = state("c")();
  return {
    id: "emitter",
    create: () => {
      const clock = VirtualClock();
      const actor = Actor({
        inputs: [goEvent],
        internal: [nextEvent],
        outputs: [nextEvent],
        states: [a, b, c],
        initial: a,
        clock,
        setup: (m) => {
          m.state(a).on(goEvent, {
            to: [b],
            handler: () => ({ state: b, emit: [nextEvent.create()] }),
          });
          m.state(b).on(nextEvent, { to: [c], handler: () => ({ state: c }) });
        },
      });
      return { actor, clock };
    },
  };
}

interface Played {
  target: FuzzTarget;
  steps: VizStep[];
}

describe("heldSteps", () => {
  const next = { kind: "event" as const, event: "next", payload: {} };
  const goStep = { kind: "event" as const, event: "go", payload: {} };
  const tick = { kind: "advance" as const, ms: 500 };

  function played(options: Played): VizStep[] {
    const { target, steps } = options;
    const run = { name: "r", end: "c", steps };
    const ran = normalizeRun(target, run);
    return heldSteps(target, { run, ran: Either.getRight(ran) ?? [] });
  }

  test("an event a handler emits: not played twice", () => {
    expect(played({ target: emitter(), steps: [goStep, next] })).toEqual([goStep]);
  });

  test("a timer armed by the initial state: its event stays dropped", () => {
    expect(played({ target: chain({ timerIn: "a" }), steps: [tick, next] })).toEqual([tick]);
  });

  test("a timer armed later: its event is kept", () => {
    expect(played({ target: chain({ timerIn: "b" }), steps: [goStep, tick, next] })).toEqual([
      goStep,
      tick,
      next,
    ]);
  });

  test("the timer of another machine the factory returned is held too", () => {
    function onOther(name: string): VizStep {
      return { kind: "event", event: name, payload: {}, actor: { region: "other" } };
    }
    const steps = [onOther("go"), tick, onOther("next")];
    const run = { name: "r", end: "c", steps };
    const ran = normalizeRun(chainBeside({ timerIn: "b" }), run);
    expect(
      heldSteps(chainBeside({ timerIn: "b" }), { run, ran: Either.getRight(ran) ?? [] }),
    ).toEqual(steps);
  });

  test("a raw list nothing was dropped from comes back as the same array", () => {
    const ran = [goStep];
    const run = { name: "r", end: "b", steps: [goStep] };
    expect(heldSteps(chain({ timerIn: "b" }), { run, ran })).toBe(ran);
  });

  test("a held replay that ends elsewhere than the test gives what ran", () => {
    const ran = [goStep, tick];
    const run = { name: "r", end: "b", steps: [goStep, tick, next] };
    expect(heldSteps(chain({ timerIn: "b" }), { run, ran })).toBe(ran);
  });
});

describe("foundSteps", () => {
  const target: FuzzTarget = {
    id: "checkout",
    create: () => {
      const clock = VirtualClock();
      const made = checkoutAfterTimer.create({ clock });
      return { actor: made.actor, clock, made };
    },
  };
  const click = { kind: "event" as const, event: "PAY_CLICKED", payload: {} };
  const timeout = { kind: "event" as const, event: "WAITED_TOO_LONG", payload: {} };
  const wait = { kind: "advance" as const, ms: 5000 };

  test("an advance past the deadline gains the timer's event", () => {
    expect(foundSteps(target, { steps: [click, wait] })).toEqual([click, wait, timeout]);
  });

  test("a timer's event is written in after its own advance only", () => {
    expect(foundSteps(target, { steps: [click, wait, wait] })).toEqual([
      click,
      wait,
      timeout,
      wait,
    ]);
  });

  test("a timer's event the fuzzer injected is not written in twice", () => {
    expect(foundSteps(target, { steps: [click, timeout] })).toEqual([click, timeout]);
  });

  test("a run with no timer comes back as the same array", () => {
    const steps = [click];
    expect(foundSteps(target, { steps })).toBe(steps);
  });

  test("a run the machine cannot replay comes back as the same array", () => {
    const steps = [{ kind: "event" as const, event: "NOPE", payload: {} }];
    expect(foundSteps(target, { steps })).toBe(steps);
  });

  test("a timer's event whose payload is not JSON leaves the fuzzer's steps", () => {
    const goEvent = event("go")();
    const stamped = event("stamped")<{ at: bigint }>();
    const a = state("a")();
    const b = state("b")();
    const c = state("c")();
    const stampedTarget: FuzzTarget = {
      id: "stamped",
      create: () => {
        const clock = VirtualClock();
        const actor = Actor({
          inputs: [goEvent],
          internal: [stamped],
          states: [a, b, c],
          initial: a,
          clock,
          setup: (m) => {
            m.state(a).on(goEvent, { to: [b], handler: () => ({ state: b }) });
            m.state(b)
              .on(stamped, { to: [c], handler: () => ({ state: c }) })
              .effect({
                name: "timer",
                sends: [stamped],
                fn: (input) => withTimeout(500, { input, event: () => stamped.create({ at: 1n }) }),
              });
          },
        });
        return { actor, clock };
      },
    };
    const steps = [
      { kind: "event" as const, event: "go", payload: {} },
      { kind: "advance" as const, ms: 500 },
    ];
    expect(recordedSteps(stampedTarget, { steps })).toEqual(Either.left("payload is not JSON"));
    expect(foundSteps(stampedTarget, { steps })).toBe(steps);
  });

  test("a reply another machine sends the root during a step is not written in", () => {
    const kickoff = event("GO")();
    const ping = event("PING")();
    const pong = event("PONG")();
    const idle = state("idle")();
    const asked = state("asked")();
    const listening = state("listening")();
    const replying: FuzzTarget = {
      id: "asker",
      create: () => {
        const clock = VirtualClock();
        const other = Actor({
          inputs: [ping],
          outputs: [pong],
          states: [listening],
          initial: listening,
          clock,
          setup: (m) => {
            m.state(listening).on(ping, {
              to: [listening],
              handler: () => ({ state: listening, emit: [pong.create()] }),
            });
          },
        });
        const actor = Actor({
          inputs: [kickoff, pong],
          outputs: [ping],
          states: [idle, asked],
          initial: idle,
          clock,
          setup: (m) => {
            m.state(idle).on(kickoff, {
              to: [asked],
              handler: () => ({ state: asked, emit: [ping.create()] }),
            });
            m.state(asked).on(pong, { to: [asked], handler: () => ({ state: asked }) });
          },
        });
        onOutput(actor, () => other.send(ping.create()));
        onOutput(other, () => actor.send(pong.create()));
        return { actor, clock, made: { actor, other } };
      },
    };
    const steps = [{ kind: "event" as const, event: "GO", payload: {} }];
    expect(foundSteps(replying, { steps })).toBe(steps);
  });

  test("a timer's event is written in with its payload", () => {
    const kickoff = event("go")();
    const retried = event("retried")<{ attempt: number }>();
    const waiting = state("waiting")();
    const busy = state("busy")();
    const done = state("done")();
    const retrying: FuzzTarget = {
      id: "retrying",
      create: () => {
        const clock = VirtualClock();
        const actor = Actor({
          inputs: [kickoff],
          internal: [retried],
          states: [waiting, busy, done],
          initial: waiting,
          clock,
          setup: (m) => {
            m.state(waiting).on(kickoff, { to: [busy], handler: () => ({ state: busy }) });
            m.state(busy)
              .on(retried, { to: [done], handler: () => ({ state: done }) })
              .effect({
                name: "retry",
                sends: [retried],
                fn: (input) =>
                  withTimeout(500, { input, event: () => retried.create({ attempt: 2 }) }),
              });
          },
        });
        return { actor, clock };
      },
    };
    const steps: VizStep[] = [
      { kind: "event", event: "go", payload: {} },
      { kind: "advance", ms: 500 },
    ];
    expect(foundSteps(retrying, { steps })).toEqual([
      ...steps,
      { kind: "event", event: "retried", payload: { attempt: 2 } },
    ]);
  });

  test("one payload that is not JSON keeps the fuzzer's steps, whatever else was found", () => {
    const kickoff = event("go")();
    const retried = event("retried")();
    const stamped = event("stamped")<{ at: bigint }>();
    const waiting = state("waiting")();
    const busy = state("busy")();
    const done = state("done")();
    const mixed: FuzzTarget = {
      id: "mixed",
      create: () => {
        const clock = VirtualClock();
        const actor = Actor({
          inputs: [kickoff],
          internal: [retried, stamped],
          states: [waiting, busy, done],
          initial: waiting,
          clock,
          setup: (m) => {
            m.state(waiting).on(kickoff, { to: [busy], handler: () => ({ state: busy }) });
            m.state(busy)
              .on(retried, { to: [done], handler: () => ({ state: done }) })
              .effect({
                name: "retry",
                sends: [retried],
                fn: (input) => withTimeout(500, { input, event: () => retried.create() }),
              });
            m.state(done)
              .on(stamped, { to: [done], handler: () => ({ state: done }) })
              .effect({
                name: "stamp",
                sends: [stamped],
                fn: (input) => withTimeout(100, { input, event: () => stamped.create({ at: 1n }) }),
              });
          },
        });
        return { actor, clock };
      },
    };
    const steps: VizStep[] = [
      { kind: "event", event: "go", payload: {} },
      { kind: "advance", ms: 500 },
      { kind: "advance", ms: 100 },
    ];
    expect(foundSteps(mixed, { steps })).toBe(steps);
  });
});

test("a replay disposes the actor it built, whether or not it could play the steps", () => {
  let live = 0;
  const idle = state("idle")();
  const watched: FuzzTarget = {
    id: "watched",
    create: () => {
      const clock = VirtualClock();
      const actor = Actor({
        inputs: [],
        states: [idle],
        initial: idle,
        clock,
        setup: (m) => {
          m.state(idle).effect({
            name: "watch",
            fn: ({ signal }) => {
              live += 1;
              signal.addEventListener("abort", () => void (live -= 1));
            },
          });
        },
      });
      return { actor, clock };
    },
  };
  replaySteps(watched, { steps: [], effectMode: "real" });
  expect(live).toBe(0);
  replaySteps(watched, {
    steps: [{ kind: "event", event: "NOPE", payload: {} }],
    effectMode: "real",
  });
  expect(live).toBe(0);
  recordedSteps(watched, { steps: [] });
  expect(live).toBe(0);
});
