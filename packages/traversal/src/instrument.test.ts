import { instrument } from "./instrument.ts";
import { Actor, event, state } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";

function createTestActor() {
  const idleState = state("idle")();
  const activeState = state("active")();
  const doneState = state("done")().final();
  const goEvent = event("GO")();
  const finishEvent = event("FINISH")();

  return Actor({
    inputs: [goEvent, finishEvent],
    outputs: [],
    internal: [],
    states: [idleState, activeState, doneState],
    initial: idleState,
    setup: (machine) => {
      machine.state(idleState).on(goEvent, {
        to: [activeState],
        handler: () => ({ state: activeState }),
      });
      machine.state(activeState).on(finishEvent, {
        to: [doneState],
        handler: () => ({ state: doneState }),
      });
    },
  });
}

describe("instrument", () => {
  test("emits state visit entries on send", () => {
    const actor = createTestActor();
    const instrumented = instrument(actor);

    const goEvent = event("GO")();
    instrumented.send(goEvent.create());

    expect(instrumented.history.stateVisits().map((visit) => visit.stateName)).toEqual([
      "idle",
      "active",
    ]);
  });

  test("emits transition entries with prefixed from, to and event", () => {
    const actor = createTestActor();
    const instrumented = instrument(actor);

    const goEvent = event("GO")();
    instrumented.send(goEvent.create());

    expect(instrumented.history.transitions()).toEqual([
      { from: "idle", event: "GO", to: "active" },
    ]);
  });

  test("keeps the proxied state in sync with the wrapped actor", () => {
    const actor = createTestActor();
    const instrumented = instrument(actor);

    const goEvent = event("GO")();
    instrumented.send(goEvent.create());
    expect(instrumented.state.name).toBe("active");
  });

  test("returns the wrapped context unchanged", () => {
    const idleState = state("idle")();
    const tickEvent = event("TICK")();

    const actor = Actor({
      inputs: [tickEvent],
      outputs: [],
      internal: [],
      states: [idleState],
      initial: idleState,
      context: { count: 42 },
      setup: () => {},
    });

    const instrumented = instrument(actor);
    expect(instrumented.context).toEqual({ count: 42 });
  });

  test("returns snapshots that read through to the wrapped actor", () => {
    const actor = createTestActor();
    const instrumented = instrument(actor);

    expect(instrumented.snapshot()).toEqual({
      path: ["idle"],
      context: {},
      payload: undefined,
      regions: {},
    });
  });

  test("adds history entries across multiple sends", () => {
    const actor = createTestActor();
    const instrumented = instrument(actor);

    const goEvent = event("GO")();
    const finishEvent = event("FINISH")();

    instrumented.send(goEvent.create());
    const countAfterFirstSend = instrumented.history.entries().length;
    expect(countAfterFirstSend).toBeGreaterThan(0);

    instrumented.send(finishEvent.create());
    expect(instrumented.history.entries().length).toBeGreaterThan(countAfterFirstSend);

    expect(instrumented.history.transitions().map((record) => record.to)).toEqual([
      "active",
      "done",
    ]);
  });

  test("adds every sent event as a send entry", () => {
    const actor = createTestActor();
    const instrumented = instrument(actor);

    const goEvent = event("GO")();
    instrumented.send(goEvent.create());

    expect(instrumented.history.sends()).toEqual([{ event: "GO" }]);
  });

  test("creates self-transition entries with matching from and to", () => {
    const homeState = state("home")();
    const resetEvent = event("RESET")();
    const actor = Actor({
      inputs: [resetEvent],
      outputs: [],
      internal: [],
      states: [homeState],
      initial: homeState,
      setup: (machine) => {
        machine.state(homeState).on(resetEvent, {
          to: [homeState],
          handler: () => ({ state: homeState }),
        });
      },
    });

    const instrumented = instrument(actor);
    instrumented.send(resetEvent.create());
    expect(instrumented.history.transitions()).toEqual([
      { from: "home", event: "RESET", to: "home" },
    ]);
  });

  test("creates transition entries for no-op handlers without adding state visits", () => {
    const idleState = state("idle")();
    const tickEvent = event("TICK")();
    const actor = Actor({
      inputs: [tickEvent],
      outputs: [],
      internal: [],
      states: [idleState],
      initial: idleState,
      setup: (machine) => {
        machine.any().on(tickEvent, { handler: () => ({}) });
      },
    });

    const instrumented = instrument(actor);
    instrumented.send(tickEvent.create());
    expect(instrumented.history.transitions()).toEqual([
      { from: "idle", event: "TICK", to: "idle" },
    ]);
    expect(instrumented.history.stateVisits().map((visit) => visit.stateName)).toEqual(["idle"]);
    expect(instrumented.history.effects()).toEqual([]);
  });

  test("creates separate transition entries for cascaded internal events", () => {
    const startState = state("start")();
    const middleState = state("middle")();
    const endState = state("end")();
    const startEvent = event("START")();
    const nextEvent = event("NEXT")();

    const actor = Actor({
      inputs: [startEvent],
      outputs: [],
      internal: [nextEvent],
      states: [startState, middleState, endState],
      initial: startState,
      setup: (machine) => {
        machine.state(startState).on(startEvent, {
          to: [middleState],
          handler: () => ({ state: middleState }),
        });
        machine
          .state(middleState)
          .effect({
            name: "emitNext",
            fn: ({ emit }) => emit(nextEvent.create()),
          })
          .on(nextEvent, {
            to: [endState],
            handler: () => ({ state: endState }),
          });
      },
    });

    const instrumented = instrument(actor);
    instrumented.send(startEvent.create());
    const recordedPairs = instrumented.history
      .transitions()
      .map((record) => `${record.from}:${record.event}->${record.to}`)
      .sort();
    expect(recordedPairs).toEqual(["middle:NEXT->end", "start:START->middle"]);
    expect(instrumented.history.visitedStates()).toEqual(new Set(["start", "middle", "end"]));
    expect(
      instrumented.history.effects().map((effect) => `${effect.stateName}:${effect.effectName}`),
    ).toEqual(["middle:emitNext"]);
  });

  test("skips effect records when a self-transition enters an effect-less state", () => {
    const homeState = state("home")();
    const resetEvent = event("RESET")();
    const actor = Actor({
      inputs: [resetEvent],
      outputs: [],
      internal: [],
      states: [homeState],
      initial: homeState,
      setup: (machine) => {
        machine.state(homeState).on(resetEvent, {
          to: [homeState],
          handler: () => ({ state: homeState }),
        });
      },
    });

    const instrumented = instrument(actor);
    instrumented.send(resetEvent.create());
    expect(instrumented.history.transitions()).toEqual([
      { from: "home", event: "RESET", to: "home" },
    ]);
    expect(instrumented.history.effects()).toEqual([]);
  });

  test("records the effects that the initial states of the actor and its regions ran", () => {
    const home = state("home")();
    const open = state("open")();
    const leave = event("LEAVE")();
    const child = Actor({
      inputs: [],
      states: [open],
      initial: open,
      setup: (machine) => {
        machine.state(open).effect({ name: "connect", fn: () => {} });
      },
    });
    const actor = Actor({
      inputs: [leave],
      states: [home],
      initial: home,
      regions: { child },
      setup: (machine) => {
        machine
          .state(home)
          .effect({ name: "load", fn: () => {} })
          .effect({ name: "greet", fn: () => {} });
      },
    });
    expect(instrument(actor).history.effects()).toEqual([
      { stateName: "home", effectName: "load" },
      { stateName: "home", effectName: "greet" },
      { stateName: "child.open", effectName: "connect" },
    ]);
  });

  test("records the initial state and its effects when an effect moved the actor during construction", () => {
    const home = state("home")();
    const open = state("open")();
    const leave = event("LEAVE")();
    const actor = Actor({
      inputs: [],
      internal: [leave],
      states: [home, open],
      initial: home,
      setup: (machine) => {
        machine
          .state(home)
          .effect({ name: "first", sends: [leave], fn: ({ emit }) => emit(leave.create()) })
          .on(leave, { to: [open], handler: () => ({ state: open }) });
        machine.state(open).effect({ name: "connect", fn: () => {} });
      },
    });
    const { history } = instrument(actor);
    expect({ visits: history.stateVisits(), effects: history.effects() }).toEqual({
      visits: [{ stateName: "home" }, { stateName: "open" }],
      effects: [
        { stateName: "home", effectName: "first" },
        { stateName: "open", effectName: "connect" },
      ],
    });
  });

  test("records no effects of an initial state whose effect threw", () => {
    const home = state("home")();
    const actor = Actor({
      inputs: [],
      states: [home],
      initial: home,
      setup: (machine) => {
        machine
          .state(home)
          .effect({ name: "fail", fn: () => JSON.parse("{") })
          .effect({ name: "later", fn: () => {} });
      },
    });
    const { history } = instrument(actor);
    expect({ visits: history.stateVisits(), effects: history.effects() }).toEqual({
      visits: [{ stateName: "home" }, { stateName: "__error" }],
      effects: [],
    });
  });
});
