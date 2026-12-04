import type { VizFuzzMessage, VizMachine } from "../schema.ts";
import { placeBoard } from "./board.ts";
import type { BoardLayout, PlacedPart } from "./board.ts";
import { renderBoard } from "./graph.ts";
import { partsOf } from "./parts.ts";
import { readFileSync } from "node:fs";
import { Window } from "happy-dom";
import { expect, test } from "vite-plus/test";

function reference(name: string): VizMachine {
  const file = new URL(`./reference/${name}.json`, import.meta.url);
  return JSON.parse(readFileSync(file, "utf8")) as VizMachine;
}

const whole = reference("justus-whole-app");
const PART_GAP = 12;

function gap(a: PlacedPart, b: PlacedPart): number {
  const across = Math.abs(a.x - b.x) - (a.width + b.width) / 2;
  const down = Math.abs(a.y - b.y) - (a.height + b.height) / 2;
  return Math.max(across, down);
}

function inside(box: PlacedPart, x: number, y: number, slack: number): boolean {
  return (
    Math.abs(x - box.x) < box.width / 2 + slack && Math.abs(y - box.y) < box.height / 2 + slack
  );
}

test("the whole app is 18 boxes inside the board, none closer than the gap", () => {
  const board = placeBoard(whole, 702);
  expect(board.parts).toHaveLength(18);
  expect(board.parts.map((box) => box.part)).toEqual(partsOf(whole));
  for (const box of board.parts) {
    expect(box.x - box.width / 2).toBeGreaterThanOrEqual(0);
    expect(box.y - box.height / 2).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width / 2).toBeLessThanOrEqual(board.width);
    expect(box.y + box.height / 2).toBeLessThanOrEqual(board.height);
  }
  for (const [index, box] of board.parts.entries()) {
    for (const other of board.parts.slice(index + 1)) {
      expect(gap(box, other), `${box.name} ${other.name}`).toBeGreaterThanOrEqual(PART_GAP);
    }
  }
});

test("the whole app's wires do not pass through other boxes", () => {
  const board = placeBoard(whole, 702);
  expect(board.wires.length).toBeGreaterThan(0);
  for (const wire of board.wires) {
    for (let index = 1; index < wire.points.length; index++) {
      const from = wire.points[index - 1];
      const to = wire.points[index];
      if (from === undefined || to === undefined) continue;
      const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2));
      for (let step = 0; step <= steps; step++) {
        const x = from.x + ((to.x - from.x) * step) / steps;
        const y = from.y + ((to.y - from.y) * step) / steps;
        for (const box of board.parts) {
          if (box.name === wire.from || box.name === wire.to) continue;
          expect(inside(box, x, y, 2), `${wire.from}>${wire.to} at ${box.name}`).toBe(false);
        }
      }
    }
    expect(wire.path.startsWith("M")).toBe(true);
    expect(wire.dotGap).toBeGreaterThan(0);
  }
});

test("boxes that wires do not reach fill rows no wider than the board", () => {
  const narrow = placeBoard(whole, 300);
  const wide = placeBoard(whole, 1400);
  const rows = (board: BoardLayout): number => new Set(board.parts.map((box) => box.y)).size;
  expect(rows(narrow)).toBeGreaterThan(rows(wide));
  const wired = new Set(wide.wires.flatMap((wire) => [wire.from, wire.to]));
  const loose = wide.parts.filter((box) => !wired.has(box.part));
  expect(loose.length).toBeGreaterThan(0);
  const block = Math.max(
    ...wide.parts.filter((box) => wired.has(box.part)).map((box) => box.y + box.height / 2),
  );
  for (const box of loose) expect(box.y - box.height / 2).toBeGreaterThanOrEqual(block);
});

function messageBetween(from: string, to: string): VizFuzzMessage {
  return { from, event: `to_${to.replace(".", "_")}`, to };
}

test("without wires the boxes are rows only", () => {
  const board = placeBoard({ ...whole, fuzz: null }, 702);
  expect(board.wires).toEqual([]);
  expect(board.parts).toHaveLength(18);
  expect(board.parts[0]?.x).toBeLessThan(board.parts[1]?.x ?? 0);
  expect(board.parts[0]?.y).toBe(board.parts[1]?.y);
});

test("a pair that messages both ways is one forward arrow and one back arrow", () => {
  const fuzz = whole.fuzz;
  if (fuzz === null) throw new Error("reference is fuzzed");
  const board = placeBoard(
    {
      ...whole,
      fuzz: {
        ...fuzz,
        messages: [messageBetween("join.a", "sync.b"), messageBetween("sync.b", "join.a")],
      },
    },
    702,
  );
  expect(board.wires.map((wire) => [wire.from, wire.to, wire.back])).toEqual([
    ["join", "sync", false],
    ["sync", "join", true],
  ]);
});

test("a message inside one part is not drawn", () => {
  const fuzz = whole.fuzz;
  if (fuzz === null) throw new Error("reference is fuzzed");
  const board = placeBoard(
    {
      ...whole,
      fuzz: {
        ...fuzz,
        messages: [messageBetween("join.a", "sync.b"), messageBetween("join.a", "join.c")],
      },
    },
    702,
  );
  expect(board.wires.map((wire) => [wire.from, wire.to])).toEqual([["join", "sync"]]);
});

test("a width narrower than the wired block still fills rows to the block's width", () => {
  const board = placeBoard(whole, 50);
  const wired = new Set(board.wires.flatMap((wire) => [wire.from, wire.to]));
  const loose = board.parts.filter((box) => !wired.has(box.part));
  const rows = new Set(loose.map((box) => box.y)).size;
  expect(rows).toBeLessThan(loose.length);
  for (const box of board.parts) expect(box.x + box.width / 2).toBeLessThanOrEqual(board.width);
});

test("the whole app fits the width asked for, with its handoffs drawn as they run", () => {
  const board = placeBoard(whole, 702);
  expect(board.width).toBeLessThanOrEqual(702);
  expect(board.wires.map((wire) => `${wire.from}>${wire.to}:${wire.text}`)).toEqual([
    "onboarding>folders:NAME_SEEN",
    "folders>join:namesHeard",
    "folders>join:whoMustUpdateChanged",
    "folders>sync:STATUS_SEEN",
    "sync>reach:REACHED",
    "sync>reach:UNREACHABLE",
    "people>requests:REFRESH",
    "sync>folders:back to 2: NAME_SEEN",
  ]);
});

test("a box wider than the board still takes the first row", () => {
  const board = placeBoard({ ...whole, fuzz: null }, 10);
  expect(board.parts[0]?.y).toBe(12 + 28 / 2);
  expect(new Set(board.parts.map((box) => box.y)).size).toBe(board.parts.length);
});

const checkoutFlow: VizFuzzMessage[] = [
  { from: "cart", event: "checkedOut", to: "payment" },
  { from: "payment", event: "paid", to: "packing" },
  { from: "packing", event: "packed", to: "shipping" },
  { from: "payment", event: "declined", to: "cart" },
];

function checkoutBoard(): VizMachine {
  const fuzz = whole.fuzz;
  if (fuzz === null) throw new Error("reference is fuzzed");
  return {
    ...whole,
    id: "checkout",
    actors: ["cart", "payment", "packing", "shipping"],
    fuzz: { ...fuzz, messages: checkoutFlow },
  };
}

test("the checkout board numbers its machines in hand-over order and labels each arrow", () => {
  const board = placeBoard(checkoutBoard(), 702);
  const numbered = board.parts.map((box) => [box.name, box.order]);
  expect(numbered).toEqual([
    ["checkout", undefined],
    ["cart", 1],
    ["payment", 2],
    ["packing", 3],
    ["shipping", 4],
  ]);
  expect(board.wires.map((wire) => [wire.event, wire.text, wire.back])).toEqual([
    ["checkedOut", "checkedOut", false],
    ["paid", "paid", false],
    ["packed", "packed", false],
    ["declined", "back to 1: declined", true],
  ]);
});

test("the checkout board draws numbered boxes, labelled arrows and the back arrow dashed", async () => {
  const window = new Window();
  const svg = renderBoard(window.document as unknown as Document, checkoutBoard(), {
    width: 702,
    open: () => {},
  });
  const declined = svg.querySelector('g.message[data-event="declined"]');
  const drawn = {
    boxes: [...svg.querySelectorAll(".part text")].map((node) => node.textContent),
    arrows: [...svg.querySelectorAll("g.message")].map((node) => [
      node.getAttribute("data-event"),
      node.hasAttribute("data-back"),
    ]),
    declined: [
      declined?.querySelector("path")?.getAttribute("stroke-dasharray"),
      declined?.querySelector("text")?.textContent,
    ],
  };
  await window.happyDOM.close();
  expect(drawn).toEqual({
    boxes: ["checkout", "1 cart", "2 payment", "3 packing", "4 shipping"],
    arrows: [
      ["checkedOut", false],
      ["paid", false],
      ["packed", false],
      ["declined", true],
    ],
    declined: ["4 3", "back to 1: declined"],
  });
});

/** The centre of each numbered box, in hand-over order. */
function spotsOf(board: BoardLayout): Array<[string, number, number]> {
  const spots: Array<[string, number, number]> = [];
  for (const box of board.parts) {
    if (box.order !== undefined) spots.push([box.name, box.x, box.y]);
  }
  return spots;
}

test("a back handoff does not move the boxes of the forward flow", () => {
  const base = checkoutBoard();
  const fuzz = base.fuzz;
  if (fuzz === null) throw new Error("reference is fuzzed");
  const forwardOnly = placeBoard(
    { ...base, fuzz: { ...fuzz, messages: checkoutFlow.filter((m) => m.event !== "declined") } },
    702,
  );
  const withBack = placeBoard(base, 702);
  expect(spotsOf(withBack)).toEqual(spotsOf(forwardOnly));
});

test("the checkout board's boxes and arrows say their order, their ends and their events", async () => {
  const window = new Window();
  const svg = renderBoard(window.document as unknown as Document, checkoutBoard(), {
    width: 702,
    open: () => {},
  });
  const drawn = {
    board: svg.getAttribute("aria-label"),
    boxes: [...svg.querySelectorAll("g.part")].map((node) => [
      node.getAttribute("data-part"),
      node.getAttribute("data-order") ?? undefined,
      node.getAttribute("aria-label"),
    ]),
    arrows: [...svg.querySelectorAll("g.message")].map((node) => [
      node.getAttribute("data-from"),
      node.getAttribute("data-to"),
      node.getAttribute("data-event"),
      node.querySelector("title")?.textContent,
      node.getAttribute("aria-label"),
    ]),
  };
  await window.happyDOM.close();
  expect(drawn.board).toBe("Flow of 5 machines, in order");
  expect(drawn.boxes).toEqual([
    ["", undefined, "Machine checkout."],
    ["cart", "1", "Machine 1: cart. Hands to 2 payment on checkedOut."],
    [
      "payment",
      "2",
      "Machine 2: payment. Hands to 3 packing on paid. Hands to 1 cart on declined.",
    ],
    ["packing", "3", "Machine 3: packing. Hands to 4 shipping on packed."],
    ["shipping", "4", "Machine 4: shipping."],
  ]);
  expect(drawn.arrows).toEqual([
    [
      "cart",
      "payment",
      "checkedOut",
      "cart sends checkedOut to payment, seen in replayed runs",
      "Handoff: cart to payment on checkedOut",
    ],
    [
      "payment",
      "packing",
      "paid",
      "payment sends paid to packing, seen in replayed runs",
      "Handoff: payment to packing on paid",
    ],
    [
      "packing",
      "shipping",
      "packed",
      "packing sends packed to shipping, seen in replayed runs",
      "Handoff: packing to shipping on packed",
    ],
    [
      "payment",
      "cart",
      "declined",
      "payment sends declined to cart, seen in replayed runs",
      "Back handoff: payment to cart on declined",
    ],
  ]);
});
