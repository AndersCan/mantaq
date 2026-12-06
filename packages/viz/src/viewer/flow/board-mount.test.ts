// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { mountFlowBoard } from "./board-mount.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import type { VizDocument, VizMachine, VizOutputRoutes } from "../../schema.ts";

const whole: VizMachine = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "reference", "justus-whole-app.json"), "utf8"),
);

function documentOf(ids: string[]): VizDocument {
  return { schemaVersion: VIZ_SCHEMA_VERSION, machines: ids.map((id) => ({ ...whole, id })) };
}

const checkoutRoutes: VizOutputRoutes = {
  cart: { checkedOut: [{ to: "payment", event: "checkedOut", at: "cart.ts:4" }] },
  payment: {
    paid: [{ to: "packing", event: "paid", at: "payment.ts:9" }],
    declined: [{ to: "cart", event: "declined", at: "payment.ts:12" }],
  },
  packing: { packed: [{ to: "shipping", event: "packed", at: "packing.ts:3" }] },
};

const checkoutIds = ["cart", "payment", "packing", "shipping"];

function boxes(root: HTMLElement): SVGGElement[] {
  return [...root.querySelectorAll<SVGGElement>("g.part")];
}

interface BoxNamed {
  root: HTMLElement;
  name: string;
}

function boxNamed(options: BoxNamed): SVGGElement {
  const found = boxes(options.root).find((box) => box.getAttribute("data-part") === options.name);
  if (found === undefined) throw new Error(`no box ${options.name}`);
  return found;
}

test("the checkout draws four numbered boxes, in hand-over order", () => {
  const root = document.createElement("div");
  document.body.append(root);
  mountFlowBoard(root, { viz: documentOf(checkoutIds), routes: checkoutRoutes, open: () => {} });
  expect(boxes(root).map((box) => box.querySelector("text")?.textContent)).toEqual([
    "1 cart",
    "2 payment",
    "3 packing",
    "4 shipping",
  ]);
  expect(root.querySelector("[role=status]")).toBeNull();
});

test("a click on a box opens that machine, and Enter on a focused box does too", () => {
  const root = document.createElement("div");
  document.body.append(root);
  const opened: string[] = [];
  mountFlowBoard(root, {
    viz: documentOf(checkoutIds),
    routes: checkoutRoutes,
    open: (name) => opened.push(name),
  });
  boxNamed({ root, name: "payment" }).dispatchEvent(new MouseEvent("click", { bubbles: true }));
  boxNamed({ root, name: "packing" }).dispatchEvent(
    new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
  );
  expect(opened).toEqual(["payment", "packing"]);
});

test("with no routes the board says no machine has an order yet, and draws them in document order", () => {
  const root = document.createElement("div");
  document.body.append(root);
  mountFlowBoard(root, { viz: documentOf(["b", "a"]), open: () => {} });
  expect(root.querySelector("[role=status]")?.textContent).toBe(
    "No app code hands one machine's output to another, so these machines have no order yet.",
  );
  expect(boxes(root).map((box) => box.querySelector("text")?.textContent)).toEqual(["b", "a"]);
});

test("focusMachine focuses that machine's box after mounting", () => {
  const root = document.createElement("div");
  document.body.append(root);
  mountFlowBoard(root, {
    viz: documentOf(checkoutIds),
    routes: checkoutRoutes,
    open: () => {},
    focusMachine: "payment",
  });
  expect(document.activeElement).toBe(boxNamed({ root, name: "payment" }));
});

test("unmount disconnects the width observer", () => {
  const log: string[] = [];
  function FakeObserver(callback: ResizeObserverCallback): object {
    log.push(typeof callback);
    return {
      observe: () => log.push("observe"),
      unobserve: () => undefined,
      disconnect: () => log.push("disconnect"),
    };
  }
  const previous = Reflect.get(window, "ResizeObserver");
  Reflect.set(window, "ResizeObserver", FakeObserver);
  try {
    const root = document.createElement("div");
    document.body.append(root);
    const unmount = mountFlowBoard(root, { viz: documentOf(checkoutIds), open: () => {} });
    unmount();
    expect(log).toEqual(["function", "observe", "disconnect"]);
  } finally {
    Reflect.set(window, "ResizeObserver", previous);
  }
});
