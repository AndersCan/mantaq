import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import { onOutput, withTimeout } from "@mantaq/sugar";
import { Either } from "@mantaq/utils";
import { foundSteps } from "../record/runs.ts";
import type { FuzzTarget } from "../fuzz/run.ts";
import { recordedSteps } from "./replay.ts";

const payClicked = event("PAY_CLICKED")();
const waitedTooLong = event("WAITED_TOO_LONG")<{ at: Date }>();
const browsing = state("browsing")();
const waiting = state("waiting")();
const gaveUp = state("gaveUp")().final();

const dated: FuzzTarget = {
  id: "dated",
  create: () => {
    const clock = VirtualClock();
    const actor = Actor({
      inputs: [payClicked],
      internal: [waitedTooLong],
      states: [browsing, waiting, gaveUp],
      initial: browsing,
      clock,
      setup: (m) => {
        m.state(browsing).on(payClicked, { to: [waiting], handler: () => ({ state: waiting }) });
        m.state(waiting)
          .effect({
            name: "deadline",
            sends: [waitedTooLong],
            fn: (input) =>
              withTimeout(3000, { input, event: () => waitedTooLong.create({ at: new Date(0) }) }),
          })
          .on(waitedTooLong, {
            to: [gaveUp],
            handler: (ev) => {
              ev.payload.at.getTime();
              return { state: gaveUp };
            },
          });
      },
    });
    return { actor, clock };
  },
};

const steps = [
  { kind: "event" as const, event: "PAY_CLICKED", payload: {} },
  { kind: "advance" as const, ms: 5000 },
];

describe("a timer whose payload is a Date", () => {
  test("is not written in as a string the handler cannot read", () => {
    expect(recordedSteps(dated, { steps })).toEqual(Either.left("payload is not JSON"));
    expect(foundSteps(dated, { steps })).toBe(steps);
  });
});

const lost = event("LOST")<{ value: unknown }>();

function valueTimer(value: unknown): FuzzTarget {
  return {
    id: "valueTimer",
    create: () => {
      const clock = VirtualClock();
      const actor = Actor({
        inputs: [payClicked],
        internal: [lost],
        states: [browsing, waiting, gaveUp],
        initial: browsing,
        clock,
        setup: (m) => {
          m.state(browsing).on(payClicked, { to: [waiting], handler: () => ({ state: waiting }) });
          m.state(waiting)
            .effect({
              name: "deadline",
              sends: [lost],
              fn: (input) => withTimeout(3000, { input, event: () => lost.create({ value }) }),
            })
            .on(lost, { to: [gaveUp], handler: () => ({ state: gaveUp }) });
        },
      });
      return { actor, clock };
    },
  };
}

describe("a timer whose payload JSON would change or drop", () => {
  const cases: Array<[string, unknown]> = [
    ["NaN", NaN],
    ["Infinity", Infinity],
    ["-0", -0],
    ["a Set", new Set(["a"])],
    ["an undefined array element", [undefined]],
  ];
  for (const [name, value] of cases) {
    test(`is not written in as data when it is ${name}`, () => {
      expect(recordedSteps(valueTimer(value), { steps })).toEqual(
        Either.left("payload is not JSON"),
      );
    });
  }

  test("is written in when a field is undefined, since reads of it are unchanged", () => {
    const written = { kind: "event" as const, event: "LOST", payload: { value: { n: undefined } } };
    expect(recordedSteps(valueTimer({ n: undefined }), { steps })).toEqual(
      Either.right({ steps: [...steps, written], end: "gaveUp" }),
    );
  });

  test("is still written in when it is plain JSON data", () => {
    const payload = { n: 1.5, tags: ["a", true, 0], nested: { ok: "yes" } };
    const written = { kind: "event" as const, event: "LOST", payload: { value: payload } };
    expect(recordedSteps(valueTimer(payload), { steps })).toEqual(
      Either.right({ steps: [...steps, written], end: "gaveUp" }),
    );
  });
});

const kickoff = event("GO")();
const check = event("CHECK")();
const start = event("START")();
const finish = event("FINISH")();
const timedOut = event("TIMED_OUT")();
const idle = state("idle")();
const running = state("running")();
const done = state("done")().final();
const childIdle = state("childIdle")();
const childWaiting = state("childWaiting")();
const childDone = state("childDone")();

const childTimer: FuzzTarget = {
  id: "childTimer",
  create: () => {
    const clock = VirtualClock();
    const child = Actor({
      inputs: [start, finish],
      internal: [timedOut],
      states: [childIdle, childWaiting, childDone],
      initial: childIdle,
      clock,
      setup: (m) => {
        m.state(childIdle).on(start, {
          to: [childWaiting],
          handler: () => ({ state: childWaiting }),
        });
        m.state(childWaiting)
          .effect({
            name: "wait",
            sends: [timedOut],
            fn: (input) => withTimeout(1000, { input, event: () => timedOut.create() }),
          })
          .on(timedOut, { to: [childDone], handler: () => ({ state: childDone }) });
      },
    });
    const root = Actor({
      inputs: [kickoff, check],
      outputs: [start, finish],
      states: [idle, running, done],
      initial: idle,
      clock,
      setup: (m) => {
        m.state(idle).on(kickoff, {
          to: [running],
          handler: () => ({ state: running, emit: [start.create()] }),
        });
        m.state(running).on(check, {
          to: [done],
          handler: () => ({ state: done, emit: [finish.create()] }),
        });
      },
    });
    onOutput(root, (out) => {
      if (out.type === start.type) child.send(start.create());
      if (out.type === finish.type) child.send(finish.create());
    });
    return { actor: root, clock, made: { actor: root, child } };
  },
};

describe("a lost message found after a child machine's timer", () => {
  test("plays the child's timer event before the loss", () => {
    const played = [
      { kind: "event" as const, event: "GO", payload: {} },
      { kind: "advance" as const, ms: 1000 },
      { kind: "event" as const, event: "CHECK", payload: {} },
    ];
    expect(foundSteps(childTimer, { steps: played })).toEqual([
      { kind: "event", event: "GO", payload: {} },
      { kind: "advance", ms: 1000 },
      { kind: "event", event: "TIMED_OUT", payload: {}, actor: { region: "child" } },
      { kind: "event", event: "CHECK", payload: {} },
    ]);
  });
});

describe("a child machine's own event step", () => {
  test("is recorded once, not doubled by the copy the child took", () => {
    const played = [
      { kind: "event" as const, event: "GO", payload: {} },
      { kind: "event" as const, event: "TIMED_OUT", payload: {}, actor: { region: "child" } },
    ];
    expect(recordedSteps(childTimer, { steps: played })).toEqual(
      Either.right({ steps: played, end: "running" }),
    );
  });
});
