import { buildGraph } from "./graph.ts";
import { Actor, event, state } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";

function createFlatActor() {
  const idleState = state("idle")();
  const activeState = state("active")();
  const goEvent = event("GO")();

  return Actor({
    inputs: [goEvent],
    outputs: [],
    internal: [],
    states: [idleState, activeState],
    initial: idleState,
    setup: (machine) => {
      machine.state(idleState).on(goEvent, {
        to: [activeState],
        handler: () => ({ state: activeState }),
      });
    },
  });
}

function createAnyWildcardActor() {
  const idleState = state("idle")();
  const activeState = state("active")();
  const goEvent = event("GO")();

  return Actor({
    inputs: [goEvent],
    outputs: [],
    internal: [],
    states: [idleState, activeState],
    initial: idleState,
    setup: (machine) => {
      machine.any().on(goEvent, { to: [activeState], handler: () => ({ state: activeState }) });
    },
  });
}

function createInternalEventActor() {
  const idleState = state("idle")();
  const activeState = state("active")();
  const goEvent = event("GO")();
  const pingEvent = event("PING")();

  return Actor({
    inputs: [goEvent],
    outputs: [],
    internal: [pingEvent],
    states: [idleState, activeState],
    initial: idleState,
    setup: (machine) => {
      machine
        .state(idleState)
        .on(goEvent, {
          to: [activeState],
          handler: () => ({ state: activeState }),
        })
        .on(pingEvent, {
          to: [idleState],
          handler: () => ({ state: idleState }),
        });
    },
  });
}

function createFinalStateActor() {
  const idleState = state("idle")();
  const doneState = state("done")().final();
  const finishEvent = event("FINISH")();

  return Actor({
    inputs: [finishEvent],
    outputs: [],
    internal: [],
    states: [idleState, doneState],
    initial: idleState,
    setup: (machine) => {
      machine.state(idleState).on(finishEvent, {
        to: [doneState],
        handler: () => ({ state: doneState }),
      });
    },
  });
}

function createRegionActor() {
  const childStateA = state("childA")();
  const childStateB = state("childB")();
  const toggleEvent = event("TOGGLE")();

  const child = Actor({
    inputs: [toggleEvent],
    outputs: [],
    internal: [],
    states: [childStateA, childStateB],
    initial: childStateA,
    setup: (machine) => {
      machine.state(childStateA).on(toggleEvent, {
        to: [childStateB],
        handler: () => ({ state: childStateB }),
      });
    },
  });

  const parentState = state("parent")();
  const startEvent = event("START")();

  return Actor({
    inputs: [startEvent],
    outputs: [],
    internal: [],
    states: [parentState],
    initial: parentState,
    regions: { region1: child },
    setup: (machine) => {
      machine.state(parentState).on(startEvent, {
        to: [parentState],
        handler: () => ({ state: parentState }),
      });
    },
  });
}

function isTransitionExplosion(): never {
  throw new Error("fail");
}

const initialNode = {
  id: "__initial__",
  label: "",
  isActive: false,
  isFinal: false,
  isInitial: true,
};

describe("buildGraph", () => {
  test("returns nodes and edges for a flat actor with one transition", () => {
    const graph = buildGraph(createFlatActor());

    expect(graph).toEqual({
      nodes: [
        { id: "idle", label: "idle", isActive: true, isFinal: false },
        { id: "active", label: "active", isActive: false, isFinal: false },
        initialNode,
      ],
      edges: [
        {
          id: "idle-GO-active",
          source: "idle",
          target: "active",
          label: "GO",
          isActive: true,
          isUndetermined: false,
          isStay: false,
          isDeclared: true,
          contexts: ["default"],
        },
        {
          id: "__initial__->idle",
          source: "__initial__",
          target: "idle",
          label: "",
          isActive: true,
          contexts: [],
        },
      ],
    });
  });

  test("returns onAny edges once, from the any-state source", () => {
    const graph = buildGraph(createAnyWildcardActor());

    expect(graph.nodes.filter((node) => node.isAny)).toEqual([
      { id: "*", label: "any state", isActive: false, isFinal: false, isAny: true },
    ]);
    expect(graph.edges).toEqual([
      {
        id: "*-GO-active",
        source: "*",
        target: "active",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["default"],
      },
      {
        id: "__initial__->idle",
        source: "__initial__",
        target: "idle",
        label: "",
        isActive: true,
        contexts: [],
      },
    ]);
  });

  test("returns internal-marked edges when their events are declared internal", () => {
    const actor = createInternalEventActor();
    const graph = buildGraph(actor, { internalIds: new Set(["PING"]) });

    expect(graph.edges).toEqual([
      {
        id: "idle-GO-active",
        source: "idle",
        target: "active",
        label: "GO",
        isActive: true,
        isInternal: false,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["default"],
      },
      {
        id: "idle-PING-idle",
        source: "idle",
        target: "idle",
        label: "PING",
        isActive: true,
        isInternal: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["default"],
      },
      {
        id: "__initial__->idle",
        source: "__initial__",
        target: "idle",
        label: "",
        isActive: true,
        contexts: [],
      },
    ]);
  });

  test("returns region child nodes and edges alongside parent nodes", () => {
    const graph = buildGraph(createRegionActor());

    expect(graph.nodes.map((node) => node.label)).toEqual(["parent", "childA", "childB", ""]);
    expect(graph.edges.filter((edge) => edge.label === "TOGGLE")).toEqual([
      {
        id: "region1.childA-TOGGLE-region1.childB",
        source: "region1.childA",
        target: "region1.childB",
        label: "TOGGLE",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["default"],
      },
    ]);
    expect(graph.edges.filter((edge) => edge.label === "START")).toEqual([
      {
        id: "parent-START-parent",
        source: "parent",
        target: "parent",
        label: "START",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["default"],
      },
    ]);
  });

  test("returns an inactive any-state source once the machine is final", () => {
    const idleState = state("idle")();
    const doneState = state("done")().final();
    const goEvent = event("GO")();
    const actor = Actor({
      inputs: [goEvent],
      states: [idleState, doneState],
      initial: idleState,
      setup: (machine) => {
        machine.any().on(goEvent, { to: [doneState], handler: () => ({ state: doneState }) });
      },
    });

    expect(buildGraph(actor).edges.map((edge) => edge.id)).toEqual([
      "*-GO-done",
      "__initial__->idle",
    ]);
    actor.send(goEvent.create());
    expect(buildGraph(actor).edges.find((edge) => edge.source === "*")?.isActive).toBe(false);
  });

  test("labels an effect self-loop with the effect names and sends, in registration order", () => {
    const idleState = state("idle")();
    const loaded = event("loaded")();
    const actor = Actor({
      inputs: [],
      internal: [loaded],
      states: [idleState],
      initial: idleState,
      setup: (machine) => {
        machine
          .state(idleState)
          .effect({ name: "loadUser", sends: [loaded], fn: () => undefined })
          .effect({ name: "startPolling", fn: () => undefined });
      },
    });
    const loop = buildGraph(actor).edges.find((edge) => edge.label === "effect:idle");
    expect(loop?.effects).toEqual([
      { name: "loadUser", sends: ["loaded"] },
      { name: "startPolling", sends: null },
    ]);
  });

  test("returns final markers on final states", () => {
    const graph = buildGraph(createFinalStateActor());

    expect(graph.nodes).toEqual([
      { id: "idle", label: "idle", isActive: true, isFinal: false },
      { id: "done", label: "done", isActive: false, isFinal: true },
      initialNode,
    ]);
  });

  test("returns a stay edge without contexts when a stay-only handler fails", () => {
    const idleState = state("idle")();
    const goEvent = event("GO")();

    const actor = Actor({
      inputs: [goEvent],
      outputs: [],
      internal: [],
      states: [idleState],
      initial: idleState,
      setup: (machine) => {
        machine.state(idleState).on(goEvent, { handler: isTransitionExplosion });
      },
    });

    const graph = buildGraph(actor);

    expect(graph.edges).toEqual([
      {
        id: "idle-GO-stay",
        source: "idle",
        target: "idle",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: true,
        isDeclared: true,
        contexts: [],
      },
      {
        id: "__initial__->idle",
        source: "__initial__",
        target: "idle",
        label: "",
        isActive: true,
        contexts: [],
      },
    ]);
  });

  test("adds the initial pseudo-node ahead of the resolved initial state", () => {
    const graph = buildGraph(createFlatActor());

    expect(graph.nodes.filter((node) => node.isInitial)).toEqual([initialNode]);
    expect(graph.edges.filter((edge) => edge.source === "__initial__")).toEqual([
      {
        id: "__initial__->idle",
        source: "__initial__",
        target: "idle",
        label: "",
        isActive: true,
        contexts: [],
      },
    ]);
  });

  test("resolves the initial pseudo-node target for object-form initials with payloads", () => {
    const idleState = state("idle")();
    const activeState = state("active")();
    const goEvent = event("GO")();

    const actor = Actor({
      inputs: [goEvent],
      outputs: [],
      internal: [],
      states: [idleState, activeState],
      initial: { state: idleState, payload: { count: 0 } },
      setup: (machine) => {
        machine.state(idleState).on(goEvent, {
          to: [activeState],
          handler: () => ({ state: activeState }),
        });
      },
    });

    const graph = buildGraph(actor);

    expect(graph.nodes.filter((node) => node.isInitial)).toEqual([initialNode]);
    expect(graph.edges.filter((edge) => edge.source === "__initial__")).toEqual([
      {
        id: "__initial__->idle",
        source: "__initial__",
        target: "idle",
        label: "",
        isActive: true,
        contexts: [],
      },
    ]);
  });

  test("updates the active marker after a transition is sent", () => {
    const actor = createFlatActor();
    const goEvent = event("GO")();
    actor.send(goEvent.create());

    const graph = buildGraph(actor);
    expect(graph.nodes.filter((node) => node.isActive)).toEqual([
      { id: "active", label: "active", isActive: true, isFinal: false },
    ]);
  });

  test("returns default-context edges when only sampleContext is given", () => {
    const graph = buildGraph(createFlatActor(), { sampleContext: { level: 1 } });

    expect(graph.edges.filter((edge) => edge.label === "GO")).toEqual([
      {
        id: "idle-GO-active",
        source: "idle",
        target: "active",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["default"],
      },
    ]);
  });
});

describe("buildGraph with sampleContexts", () => {
  function createContextBranchActor() {
    const idleState = state("idle")();
    const activeState = state("active")();
    const blockedState = state("blocked")();
    const goEvent = event("GO")();

    return Actor({
      inputs: [goEvent],
      outputs: [],
      internal: [],
      states: [idleState, activeState, blockedState],
      initial: idleState,
      context: { ready: false },
      setup: (machine) => {
        machine.state(idleState).on(goEvent, {
          to: [activeState, blockedState],
          handler: (_sentEvent, { context }) =>
            context.get().ready ? { state: activeState } : { state: blockedState },
        });
      },
    });
  }

  test("returns every declared target; probing labels only the reached one", () => {
    const graph = buildGraph(createContextBranchActor(), {
      sampleContexts: { ready: { ready: true } },
    });

    expect(graph.edges.filter((edge) => edge.label === "GO")).toEqual([
      {
        id: "idle-GO-active",
        source: "idle",
        target: "active",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["ready"],
      },
      {
        id: "idle-GO-blocked",
        source: "idle",
        target: "blocked",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: [],
      },
    ]);
  });

  test("returns two edges for the same event when two contexts are sampled", () => {
    const graph = buildGraph(createContextBranchActor(), {
      sampleContexts: {
        ready: { ready: true },
        notReady: { ready: false },
      },
    });

    expect(graph.edges.filter((edge) => edge.label === "GO")).toEqual([
      {
        id: "idle-GO-active",
        source: "idle",
        target: "active",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["ready"],
      },
      {
        id: "idle-GO-blocked",
        source: "idle",
        target: "blocked",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["notReady"],
      },
    ]);
  });

  test("returns merged edges when multiple sampled contexts share a target", () => {
    const idleState = state("idle")();
    const activeState = state("active")();
    const goEvent = event("GO")();

    const actor = Actor({
      inputs: [goEvent],
      outputs: [],
      internal: [],
      states: [idleState, activeState],
      initial: idleState,
      context: { note: "" },
      setup: (machine) => {
        machine.state(idleState).on(goEvent, {
          to: [activeState],
          handler: () => ({ state: activeState }),
        });
      },
    });

    const graph = buildGraph(actor, {
      sampleContexts: {
        alpha: { note: "alpha" },
        beta: { note: "beta" },
        gamma: { note: "gamma" },
      },
    });

    expect(graph.edges.filter((edge) => edge.label === "GO")).toEqual([
      {
        id: "idle-GO-active",
        source: "idle",
        target: "active",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: false,
        isDeclared: true,
        contexts: ["alpha", "beta", "gamma"],
      },
    ]);
  });

  test("adds context names to stay edges too", () => {
    const idleState = state("idle")();
    const goEvent = event("GO")();

    const actor = Actor({
      inputs: [goEvent],
      outputs: [],
      internal: [],
      states: [idleState],
      initial: idleState,
      context: { threshold: 0 },
      setup: (machine) => {
        machine.state(idleState).on(goEvent, {
          handler: (_sentEvent, { context }) => (context.get().threshold > 10 ? {} : {}),
        });
      },
    });

    const graph = buildGraph(actor, {
      sampleContexts: {
        large: { threshold: 100 },
        small: { threshold: 1 },
      },
    });

    expect(graph.edges.filter((edge) => edge.label === "GO")).toEqual([
      {
        id: "idle-GO-stay",
        source: "idle",
        target: "idle",
        label: "GO",
        isActive: true,
        isUndetermined: false,
        isStay: true,
        isDeclared: true,
        contexts: ["large", "small"],
      },
    ]);
  });
});

test("marks the active state of a region inside a region", () => {
  const go = event("GO")();
  const leafState = state("leaf")();
  const leaf = Actor({ inputs: [go], states: [leafState], initial: leafState, setup: () => {} });
  const middleState = state("middle")();
  const middle = Actor({
    inputs: [go],
    states: [middleState],
    initial: middleState,
    regions: { inner: leaf },
    setup: () => {},
  });
  const topState = state("top")();
  const top = Actor({
    inputs: [go],
    states: [topState],
    initial: topState,
    regions: { outer: middle },
    setup: () => {},
  });
  const active = buildGraph(top).nodes.filter((node) => node.isActive);
  expect(active.map((node) => node.id)).toEqual(["top", "outer.middle", "outer.inner.leaf"]);
});

test("keeps both edges when hyphenated names join to one id", () => {
  const source = state("s")();
  const short = state("c")();
  const long = state("b-c")();
  const first = event("a-b")();
  const second = event("a")();
  const actor = Actor({
    inputs: [first, second],
    states: [source, short, long],
    initial: source,
    setup: (m) => {
      m.state(source)
        .on(first, { to: [short], handler: () => ({ state: short }) })
        .on(second, { to: [long], handler: () => ({ state: long }) });
    },
  });
  const edges = buildGraph(actor).edges.filter((edge) => edge.source === "s");
  expect(edges.map(({ id, label, target }) => [id, label, target])).toEqual([
    ["s-a-b-c", "a-b", "c"],
    ["s-a-b-c~2", "a", "b-c"],
  ]);
});
