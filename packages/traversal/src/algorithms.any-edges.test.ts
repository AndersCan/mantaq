import { Actor, event, state } from "@mantaq/core";
import { buildGraph } from "./graph.ts";
import { trappedNodes } from "./algorithms.ts";
import type { ActorGraph } from "./types.ts";
import { describe, expect, test } from "vite-plus/test";

describe("trappedNodes with onAny edges", () => {
  test("treats an onAny edge to a final node as leaving every non-final state", () => {
    const graph: ActorGraph = {
      nodes: [
        { id: "idle", label: "idle", isActive: true, isFinal: false },
        { id: "done", label: "done", isActive: false, isFinal: true },
        { id: "*", label: "any state", isActive: false, isFinal: false, isAny: true },
        { id: "__initial__", label: "", isActive: false, isFinal: false },
      ],
      edges: [
        {
          id: "any-go-done",
          source: "*",
          target: "done",
          label: "GO",
          isActive: false,
          contexts: [],
        },
        {
          id: "init-idle",
          source: "__initial__",
          target: "idle",
          label: "",
          isActive: true,
          contexts: [],
        },
      ],
    };
    expect(trappedNodes(graph)).toEqual([]);
  });

  test("limits a region onAny edge to states of that region", () => {
    const graph: ActorGraph = {
      nodes: [
        { id: "r.idle", label: "idle", isActive: true, isFinal: false },
        { id: "r.done", label: "done", isActive: false, isFinal: true },
        { id: "r.*", label: "any state", isActive: false, isFinal: false, isAny: true },
        { id: "other", label: "other", isActive: false, isFinal: false },
      ],
      edges: [
        {
          id: "any-go-done",
          source: "r.*",
          target: "r.done",
          label: "GO",
          isActive: false,
          contexts: [],
        },
        {
          id: "idle-stay",
          source: "r.idle",
          target: "other",
          label: "STAY",
          isActive: true,
          contexts: [],
        },
      ],
    };
    expect(trappedNodes(graph)).toEqual(["other"]);
  });

  test("keeps a state of a nested dotted region trapped when a parent region onAny edge exists", () => {
    const graph: ActorGraph = {
      nodes: [
        { id: "a.idle", label: "idle", isActive: true, isFinal: false },
        { id: "a.done", label: "done", isActive: false, isFinal: true },
        { id: "a.*", label: "any state", isActive: false, isFinal: false, isAny: true },
        { id: "a.b.stuck", label: "stuck", isActive: false, isFinal: false },
        { id: "__initial__", label: "", isActive: false, isFinal: false },
      ],
      edges: [
        {
          id: "any-go-done",
          source: "a.*",
          target: "a.done",
          label: "GO",
          isActive: false,
          contexts: [],
        },
        {
          id: "init-idle",
          source: "__initial__",
          target: "a.idle",
          label: "",
          isActive: true,
          contexts: [],
        },
      ],
    };
    expect(trappedNodes(graph)).toEqual(["a.b.stuck"]);
  });

  test("frees a dotted state name of a region, also under the region's any edge of a built graph", () => {
    const start = event("START")();
    const finish = event("FINISH")();
    const idle = state("idle")();
    const waiting = state("wait.ing")();
    const done = state("done")().final();
    const child = Actor({
      inputs: [start, finish],
      states: [idle, waiting, done],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(start, { to: [waiting], handler: () => ({ state: waiting }) });
        m.any().on(finish, { to: [done], handler: () => ({ state: done }) });
      },
    });
    const open = state("open")();
    const closed = state("closed")().final();
    const parent = Actor({
      inputs: [finish],
      states: [open, closed],
      initial: open,
      regions: { side: child },
      setup: (m) => {
        m.state(open).on(finish, { to: [closed], handler: () => ({ state: closed }) });
      },
    });
    expect(trappedNodes(buildGraph(parent))).toEqual([]);
  });
});
