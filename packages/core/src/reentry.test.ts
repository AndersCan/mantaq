import { Actor, state, event } from "./index.ts";
import { expect, test, describe } from "vite-plus/test";

describe("stay versus self-transition", () => {
  const running = state("running")();
  const poke = event("poke")();
  const restart = event("restart")();

  function build(log: string[]) {
    return Actor({
      inputs: [poke, restart],
      states: [running],
      initial: running,
      setup: (m) => {
        m.state(running)
          .effect({
            name: "work",
            fn: ({ signal }) => {
              log.push("start");
              signal.addEventListener("abort", () => log.push("abort"));
            },
          })
          .on(restart, { to: [running], handler: () => ({ state: running }) });
        m.any().on(poke, { handler: () => ({}) });
      },
    });
  }

  test("returning {} keeps the running effect untouched", () => {
    const log: string[] = [];
    const actor = build(log);
    actor.send(poke.create());
    expect(log).toEqual(["start"]);
  });

  test("returning the current state aborts the effect and runs it again", () => {
    const log: string[] = [];
    const actor = build(log);
    actor.send(restart.create());
    expect(log).toEqual(["start", "abort", "start"]);
  });
});

describe("region output during a step", () => {
  test("a region child's output waits until the parent's step is reported", () => {
    const idle = state("idle")();
    const busy = state("busy")();
    const end = state("end")();
    const go = event("GO")();
    const other = event("OTHER")();
    const child = Actor({
      inputs: [go],
      outputs: [other],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(go, { handler: () => ({ emit: [other.create()] }) });
      },
    });
    const parent = Actor({
      inputs: [go, other],
      states: [idle, busy, end],
      initial: idle,
      regions: { child },
      setup: (m) => {
        m.state(idle).on(go, {
          to: [busy],
          handler: (_e, { actor }) => {
            actor.regions.child?.send(go.create());
            return { state: busy };
          },
        });
        m.any().on(other, { to: [end], handler: () => ({ state: end }) });
      },
    });
    const steps: string[] = [];
    parent.on("transition", { fn: (t) => void steps.push(`${t.from}->${t.to}`) });
    parent.send(go.create());
    expect([parent.state.name, steps]).toEqual(["end", ["idle->busy", "busy->end"]]);
  });
});

test("settled() resolves after a handler disposed its own actor and returned an emit", async () => {
  const idle = state("idle")();
  const busy = state("busy")();
  const go = event("go")();
  const next = event("next")();
  const actor = Actor({
    inputs: [go],
    internal: [next],
    states: [idle, busy],
    initial: idle,
    setup: (m) => {
      m.state(idle).on(go, {
        to: [busy],
        handler: (_event, { actor: self }) => {
          self.dispose();
          return { state: busy, emit: [next.create()] };
        },
      });
    },
  });
  actor.send(go.create());
  let isSettled = false;
  void actor.settled().then(() => (isSettled = true));
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect({ isSettled, state: actor.state.name }).toEqual({ isSettled: true, state: "idle" });
});

describe("events an effect emits while its state is entered", () => {
  const start = state("start")();
  const entered = state("entered")();
  const next = state("next")();
  const go = event("go")();
  const first = event("first")();
  const second = event("second")();

  function build(initial: typeof start | typeof entered) {
    const log: string[] = [];
    const actor = Actor({
      inputs: [go],
      internal: [first, second],
      states: [start, entered, next],
      initial,
      setup: (m) => {
        m.state(start).on(go, { to: [entered], handler: () => ({ state: entered }) });
        m.state(entered)
          .effect({
            name: "emitTwice",
            sends: [first, second],
            fn: ({ emit }) => {
              emit(first.create());
              emit(second.create());
              log.push("emitTwice ends");
            },
          })
          .effect({ name: "last", fn: () => void log.push("last runs") })
          .on(first, {
            to: [next],
            handler: () => {
              log.push("first");
              return { state: next };
            },
          });
        m.state(next).on(second, { handler: () => void log.push("second in next") });
      },
    });
    return { actor, log };
  }

  const expected = {
    state: "next",
    log: ["emitTwice ends", "last runs", "first", "second in next"],
  };

  test("wait until every effect of the initial state ran", () => {
    const { actor, log } = build(entered);
    expect({ state: actor.state.name, log }).toEqual(expected);
  });

  test("wait until every effect of a state entered by a transition ran", () => {
    const { actor, log } = build(start);
    actor.send(go.create());
    expect({ state: actor.state.name, log }).toEqual(expected);
  });
});
