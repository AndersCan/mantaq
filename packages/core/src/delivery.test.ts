import { Actor, event, state } from "./index.ts";
import { describe, expect, test } from "vite-plus/test";

describe("an input no state handles", () => {
  const idle = state("idle")();
  const poke = event("poke")();
  const stray = event("stray")();

  test("is dropped: state, context and listeners stay untouched", () => {
    const actor = Actor({
      inputs: [poke, stray],
      states: [idle],
      initial: idle,
      context: { count: 0 },
      setup: (m) => {
        m.state(idle).on(poke, { handler: () => ({}) });
      },
    });
    const heard: string[] = [];
    actor.on("transition", { fn: () => heard.push("transition") });
    actor.on("change", { fn: () => heard.push("change") });
    actor.on("output", { fn: () => heard.push("output") });
    actor.on("error", { fn: () => heard.push("error") });
    heard.length = 0; // a new listener is told the current snapshot once
    const before = actor.snapshot();

    actor.send(stray.create());

    expect(actor.snapshot()).toEqual(before);
    expect(heard).toEqual([]);
  });
});

describe("onAny next to a state handler", () => {
  const first = state("first")();
  const second = state("second")();
  const third = state("third")();
  const go = event("go")();
  const fromState = event("fromState")();
  const fromAny = event("fromAny")();

  function build(stateHandlerMoves: boolean) {
    const seen: string[] = [];
    const actor = Actor({
      inputs: [go],
      outputs: [fromState, fromAny],
      states: [first, second, third],
      initial: first,
      context: { log: [] as string[] },
      setup: (m) => {
        m.state(first).on(go, {
          to: [second],
          handler: () =>
            stateHandlerMoves
              ? { state: second, emit: [fromState.create()] }
              : { emit: [fromState.create()] },
        });
        m.any().on(go, {
          to: [third],
          handler: (_event, { context, state: current }) => {
            seen.push(current.name);
            context.set({ log: [...context.get().log, "any"] });
            return { state: third, emit: [fromAny.create()] };
          },
        });
      },
    });
    const outputs: string[] = [];
    actor.on("output", { fn: (out) => outputs.push(out.type) });
    return { actor, seen, outputs };
  }

  test("runs after a moving state handler and sees the new state", () => {
    const { actor, seen } = build(true);
    actor.send(go.create());
    expect(seen).toEqual(["second"]);
  });

  test("keeps its context write and emit when the state handler moved, but not its move", () => {
    const { actor, outputs } = build(true);
    actor.send(go.create());
    expect({
      state: actor.state.name,
      log: actor.snapshot().context.log,
      outputs,
    }).toEqual({ state: "second", log: ["any"], outputs: ["fromState", "fromAny"] });
  });

  test("moves when the state handler stayed", () => {
    const { actor, seen, outputs } = build(false);
    actor.send(go.create());
    expect({ state: actor.state.name, seen, outputs }).toEqual({
      state: "third",
      seen: ["first"],
      outputs: ["fromState", "fromAny"],
    });
  });
});

describe("an actor that sends to itself during a step", () => {
  const idle = state("idle")();
  const busy = state("busy")();
  const end = state("end")();
  const go = event("go")();
  const stop = event("stop")();

  test("handles the event once the step is reported, in the state it entered", () => {
    const actor = Actor({
      inputs: [go, stop],
      states: [idle, busy, end],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(go, {
          to: [busy],
          handler: (_event, { actor: self }) => {
            self.send(stop.create());
            return { state: busy };
          },
        });
        m.any().on(stop, { to: [end], handler: () => ({ state: end }) });
      },
    });
    const steps: string[] = [];
    actor.on("transition", { fn: (step) => void steps.push(`${step.from}->${step.to}`) });
    actor.send(go.create());
    expect({ state: actor.state.name, steps }).toEqual({
      state: "end",
      steps: ["idle->busy", "busy->end"],
    });
  });

  test("returns before the event is handled in a transition subscriber and in an entry effect", () => {
    const seen: string[] = [];
    let sendStop = () => {};
    const actor = Actor({
      inputs: [go, stop],
      states: [idle, busy, end],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(go, { to: [busy], handler: () => ({ state: busy }) });
        m.state(busy)
          .effect({ name: "sendStop", fn: () => sendStop() })
          .on(stop, { to: [end], handler: () => ({ state: end }) });
        m.state(end).on(go, { to: [idle], handler: () => ({ state: idle }) });
      },
    });
    sendStop = () => {
      actor.send(stop.create());
      seen.push(`effect: ${actor.state.name}`);
    };
    actor.on("transition", {
      fn: ({ to }) => {
        if (to !== "end") return;
        actor.send(go.create());
        seen.push(`subscriber: ${actor.state.name}`);
      },
    });
    actor.send(go.create());
    expect({ state: actor.state.name, seen }).toEqual({
      state: "idle",
      seen: ["effect: busy", "subscriber: end"],
    });
  });

  test("two actors that send to each other during a step both keep their moves", () => {
    const first = Actor({
      inputs: [go, stop],
      states: [idle, busy, end],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(go, {
          to: [busy],
          handler: () => {
            second.send(go.create());
            return { state: busy };
          },
        });
        m.any().on(stop, { to: [end], handler: () => ({ state: end }) });
      },
    });
    const second = Actor({
      inputs: [go],
      states: [idle],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(go, { handler: () => first.send(stop.create()) });
      },
    });
    first.send(go.create());
    expect(first.state.name).toBe("end");
  });

  test("ends an endless loop of sends with the event budget", () => {
    const actor = Actor({
      inputs: [go],
      states: [idle],
      initial: idle,
      internalBudget: 20,
      setup: (m) => {
        m.state(idle).on(go, { handler: (_event, { actor: self }) => self.send(go.create()) });
      },
    });
    actor.send(go.create());
    expect(actor.snapshot().error?.reason).toBe("budget");
  });
});
