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
