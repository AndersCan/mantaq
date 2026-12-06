import { expect, test } from "vite-plus/test";
import type { Flow, Handoff } from "./flow.ts";
import { flowOfBoard, flowOfDocument, flowOrder, flowOrderOf } from "./flow.ts";
import type { VizMachine, VizOutputRoutes } from "../../schema.ts";
import { join } from "node:path";
import { readFileSync } from "node:fs";

const whole: VizMachine = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "reference", "justus-whole-app.json"), "utf8"),
);

interface Edges {
  machines: string[];
  pairs: Array<[string, string, string]>;
}

function flowOf(edges: Edges): Flow {
  const handoffs: Handoff[] = edges.pairs.map(([from, to, event]) => ({ from, to, event }));
  return { machines: edges.machines, handoffs };
}

interface Shuffle<T> {
  items: T[];
  seed: number;
}

/** A permutation of the items from a seed: the same seed always gives the same order. */
function shuffled<T>(input: Shuffle<T>): T[] {
  const keyed: Array<{ item: T; key: number }> = [];
  for (const [index, item] of input.items.entries()) {
    keyed.push({ item, key: (index * 2654435761 + input.seed * 40503) % 4294967296 });
  }
  keyed.sort((a, b) => a.key - b.key);
  const result: T[] = [];
  for (const entry of keyed) result.push(entry.item);
  return result;
}

const checkout = flowOf({
  machines: ["cart", "payment", "packing", "shipping", "reach"],
  pairs: [
    ["cart", "payment", "checkedOut"],
    ["payment", "packing", "paid"],
    ["packing", "shipping", "packed"],
    ["payment", "cart", "declined"],
  ],
});

test("the checkout flow numbers the chain and draws the decline back", () => {
  expect(flowOrder(checkout)).toEqual({
    numbered: ["cart", "payment", "packing", "shipping"],
    apart: ["reach"],
    forward: [
      { from: "cart", to: "payment", event: "checkedOut" },
      { from: "payment", to: "packing", event: "paid" },
      { from: "packing", to: "shipping", event: "packed" },
    ],
    back: [{ from: "payment", to: "cart", event: "declined" }],
  });
});

test("a branch and a join number in document order", () => {
  const order = flowOrder(
    flowOf({
      machines: ["a", "b", "c", "d"],
      pairs: [
        ["a", "b", "go"],
        ["a", "c", "go"],
        ["b", "d", "done"],
        ["c", "d", "done"],
      ],
    }),
  );
  expect({ numbered: order.numbered, back: order.back }).toEqual({
    numbered: ["a", "b", "c", "d"],
    back: [],
  });
});

test("a pure cycle numbers from its first machine in document order", () => {
  const order = flowOrder(
    flowOf({
      machines: ["a", "b", "c"],
      pairs: [
        ["b", "c", "next"],
        ["c", "a", "next"],
        ["a", "b", "next"],
      ],
    }),
  );
  expect({ numbered: order.numbered, back: order.back }).toEqual({
    numbered: ["a", "b", "c"],
    back: [{ from: "c", to: "a", event: "next" }],
  });
});

test("the onboarding chain numbers 1, 2, 3", () => {
  const order = flowOrder(
    flowOf({
      machines: ["onboarding", "folders", "sync"],
      pairs: [
        ["onboarding", "folders", "start"],
        ["folders", "sync", "chosen"],
      ],
    }),
  );
  expect(order.numbered).toEqual(["onboarding", "folders", "sync"]);
});

test("a board with no handoffs draws every machine apart, in document order", () => {
  expect(flowOrder(flowOf({ machines: ["b", "a"], pairs: [] }))).toEqual({
    numbered: [],
    apart: ["b", "a"],
    forward: [],
    back: [],
  });
});

test("the order ignores the order the handoffs are listed in", () => {
  const expected = flowOrder(checkout);
  for (let seed = 1; seed <= 100; seed++) {
    const handoffs = shuffled({ items: checkout.handoffs, seed });
    expect(flowOrder({ ...checkout, handoffs })).toEqual(expected);
  }
});

test("a machine that hands to itself is not a handoff", () => {
  const fuzz = whole.fuzz;
  if (fuzz === null) throw new Error("reference is fuzzed");
  const [first] = fuzz.messages;
  if (first === undefined) throw new Error("reference has messages");
  const base = flowOfBoard({ ...whole, fuzz: { ...fuzz, messages: [] } });
  const withSelf = flowOfBoard({
    ...whole,
    fuzz: { ...fuzz, messages: [{ ...first, to: first.from }] },
  });
  expect(withSelf.handoffs).toEqual(base.handoffs);
});

function machineNamed(id: string): VizMachine {
  return { ...whole, id };
}

const pageRoutes: VizOutputRoutes = {
  cart: { checkedOut: [{ to: "payment", event: "checkedOut", at: "cart.ts:4" }] },
  payment: {
    paid: [{ to: "packing", event: "paid", at: "payment.ts:9" }],
    declined: [{ to: "cart", event: "declined", at: "payment.ts:12" }],
  },
  packing: { packed: [{ to: "shipping", event: "packed", at: "packing.ts:3" }] },
};

test("a page's routes make the checkout flow, with the decline back", () => {
  const machines = ["cart", "payment", "packing", "shipping", "reach"].map(machineNamed);
  const order = flowOrder(flowOfDocument(machines, pageRoutes));
  expect({ numbered: order.numbered, apart: order.apart, back: order.back }).toEqual({
    numbered: ["cart", "payment", "packing", "shipping"],
    apart: ["reach"],
    back: [{ from: "payment", to: "cart", event: "declined" }],
  });
});

test("a route to a machine not on the page is dropped", () => {
  const machines = ["cart", "payment"].map(machineNamed);
  const routes: VizOutputRoutes = {
    cart: { checkedOut: [{ to: "elsewhere", event: "checkedOut", at: "cart.ts:4" }] },
  };
  expect(flowOfDocument(machines, routes).handoffs).toEqual([]);
});

test("the same route listed twice is one handoff", () => {
  const machines = ["cart", "payment"].map(machineNamed);
  const route = { to: "payment", event: "checkedOut", at: "cart.ts:4" };
  const routes: VizOutputRoutes = { cart: { a: [route], b: [route] } };
  expect(flowOfDocument(machines, routes).handoffs).toEqual([
    { from: "cart", to: "payment", event: "checkedOut" },
  ]);
});

test("a machine's route to itself is dropped", () => {
  const machines = ["cart", "payment"].map(machineNamed);
  const routes: VizOutputRoutes = {
    cart: { again: [{ to: "cart", event: "again", at: "cart.ts:4" }] },
  };
  expect(flowOfDocument(machines, routes).handoffs).toEqual([]);
});

test("a machine id listed twice is one machine, and its first listing keeps its place", () => {
  const machines = ["cart", "payment", "cart"].map(machineNamed);
  const routes: VizOutputRoutes = {
    cart: { checkedOut: [{ to: "payment", event: "checkedOut", at: "cart.ts:4" }] },
  };
  expect(flowOfDocument(machines, routes)).toEqual({
    machines: ["cart", "payment"],
    handoffs: [{ from: "cart", to: "payment", event: "checkedOut" }],
  });
});

test("no routes at all draws every machine apart, in document order", () => {
  const machines = ["b", "a"].map(machineNamed);
  expect(flowOrder(flowOfDocument(machines, {}))).toEqual({
    numbered: [],
    apart: ["b", "a"],
    forward: [],
    back: [],
  });
});

test("forward handoffs leave a machine in the order of the machine they reach, then by event", () => {
  const flow: Flow = {
    machines: ["a", "b", "c"],
    handoffs: [
      { from: "a", to: "c", event: "y" },
      { from: "a", to: "b", event: "y" },
      { from: "a", to: "c", event: "x" },
      { from: "a", to: "b", event: "x" },
    ],
  };
  expect(flowOrder(flow).forward).toEqual([
    { from: "a", to: "b", event: "x" },
    { from: "a", to: "b", event: "y" },
    { from: "a", to: "c", event: "x" },
    { from: "a", to: "c", event: "y" },
  ]);
});

test("a handoff to a machine not in the flow is dropped, so the machines have no order", () => {
  const order = flowOrder({
    machines: ["a", "b"],
    handoffs: [{ from: "a", to: "ghost", event: "x" }],
  });
  expect({ numbered: order.numbered, forward: order.forward }).toEqual({
    numbered: [],
    forward: [],
  });
});

test("flowOrderOf numbers the handed-over machines from 1 and leaves the rest without a number", () => {
  const machines = ["cart", "payment", "packing", "notes"].map((id) => ({ ...whole, id }));
  const routes: VizOutputRoutes = {
    cart: { checkedOut: [{ to: "payment", event: "checkedOut", at: "cart.ts:4" }] },
    payment: { paid: [{ to: "packing", event: "paid", at: "payment.ts:9" }] },
  };
  const numbers = flowOrderOf(machines, routes);
  expect([...numbers.entries()]).toEqual([
    ["cart", 1],
    ["payment", 2],
    ["packing", 3],
  ]);
});
