// @vitest-environment happy-dom
import * as shopMachines from "./groups/shop-machines.ts";
import { describe, expect, test } from "vite-plus/test";
import { flowOfBoard, flowOrder } from "./flow/flow.ts";
import type { EnteredGroup, Selection } from "./graph.ts";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import type { VizFuzzMessage, VizMachine, VizState } from "../schema.ts";
import { markExplore } from "./explore.ts";
import { renderBoard, renderGraph } from "./graph.ts";
import { foldGroups } from "./groups/fold-groups.ts";
import { placeFlow } from "./flow/place.ts";
import { groupMachine } from "./groups/group-machine.ts";
import { ARROW_SIZE } from "./geometry.ts";
import { HELP_SLOT, LOCK_SLOT, placeMachine, textWidth } from "./layout.ts";

function state(id: string, initial: boolean): VizState {
  return {
    id,
    label: id,
    region: null,
    initial,
    final: false,
    effects: [],
    coverage: null,
    tested: null,
    doc: null,
  };
}

const machine: VizMachine = {
  id: "toggle",
  initial: "idle",
  regions: [],
  maps: [],
  actors: [],
  states: [state("idle", true), state("busy", false)],
  events: [],
  outputs: [],
  partOutputs: {},
  partContext: {},
  context: null,
  edges: [],
  runs: [],
  fuzz: null,
};

describe("renderGraph arrowheads", () => {
  test("the marker draws a fixed-size head with the tip on the path end", () => {
    const graph = renderGraph(document, machine, {
      select: () => undefined,
    });
    const markers = graph.querySelectorAll("marker");
    expect(markers).toHaveLength(1);
    expect(markers[0].getAttribute("markerUnits")).toBe("userSpaceOnUse");
    expect(markers[0].getAttribute("markerWidth")).toBe(String(ARROW_SIZE));
    expect(markers[0].getAttribute("markerHeight")).toBe(String(ARROW_SIZE));
    expect(markers[0].getAttribute("refX")).toBe("10");
  });

  test("each drawing on a page points at its own arrowhead", () => {
    const [first, second] = [document, document].map((doc) =>
      renderGraph(doc, machine, { select: () => undefined }),
    );
    const arrowhead = (graph: Element) => graph.querySelector("marker")?.id;
    const used = (graph: Element) =>
      new Set(
        [...graph.querySelectorAll("[marker-end]")].map((at) => at.getAttribute("marker-end")),
      );
    expect(arrowhead(first)).not.toBe(arrowhead(second));
    expect(used(first)).toEqual(new Set([`url(#${arrowhead(first)})`]));
    expect(used(second)).toEqual(new Set([`url(#${arrowhead(second)})`]));
  });
});

describe("renderGraph width", () => {
  test("floors labels at 0.6rem, caps them at 1.4em, and gives the natural width for a zoom", () => {
    const graph = renderGraph(document, machine, {
      select: () => undefined,
    });
    const match =
      /^--graph-floor: ([\d.]+)rem; --graph-cap: ([\d.]+)em; --graph-natural: (\d+)px$/.exec(
        graph.getAttribute("style") ?? "",
      );
    const units = Number(graph.getAttribute("viewBox")?.split(" ")[2]);
    expect(Number(match?.[1])).toBeCloseTo((units * 0.6) / 12, 0);
    expect(Number(match?.[2])).toBeCloseTo((units * 1.4) / 12, 0);
    expect(Number(match?.[3])).toBe(units);
  });

  test("a machine with no overlaps has no warning row", () => {
    const graph = renderGraph(document, machine, { select: () => undefined });
    const shown = {
      warning: graph.querySelector(".overlap-warning") ?? undefined,
      overlaps: graph.getAttribute("data-overlaps") ?? undefined,
      height: graph.getAttribute("height"),
    };
    const height = String(Math.ceil(placeMachine(machine).height));
    expect(shown).toStrictEqual({ warning: undefined, overlaps: undefined, height });
  });
});

describe("renderGraph guard condition", () => {
  const analyzed = {
    status: "analyzed",
    location: { file: "a.ts", line: 1, column: 1 },
    registration: "on",
    branches: [
      { conditions: ["ok"], target: { kind: "state", state: "busy" } },
      { conditions: ["!(ok)"], target: { kind: "stay" } },
    ],
    payloadReads: [],
    contextReads: [],
    contextWrites: [],
    readsActorState: false,
    comparisons: [],
    literals: [],
  };
  const guarded = {
    ...machine,
    edges: [
      {
        id: "idle-go-busy",
        from: "idle",
        event: "go",
        to: "busy",
        kind: "transition",
        origin: "declared",
        emits: [],
        contexts: [],
        explanation: analyzed,
        doc: null,
        coverage: null,
        tested: null,
      },
    ],
  } as unknown as VizMachine;

  test("on a two-line label the ? sits on the event's line", () => {
    const graph = renderGraph(document, guarded, {
      select: () => undefined,
      details: () => undefined,
    });
    const top = Number(
      graph.querySelector('g.edge[data-edge-id="idle-go-busy"] text')?.getAttribute("y"),
    );
    expect(Number(graph.querySelector("[data-details-edge] .ring")?.getAttribute("cy"))).toBe(
      top - 4,
    );
  });

  test("the condition is a second line on the arrow and in its aria-label", () => {
    const graph = renderGraph(document, guarded, {
      select: () => undefined,
    });
    const edge = graph.querySelector('g.edge[data-edge-id="idle-go-busy"]');
    expect(edge?.querySelector(".edge-condition")?.textContent).toBe("ok");
    expect(edge?.querySelector("tspan")?.textContent).toBe("go");
    expect(edge?.getAttribute("aria-label")).toBe("idle on go to busy when ok");
  });

  test("the else arm reads as else in its aria-label", () => {
    const [first] = guarded.edges;
    const split = {
      ...guarded,
      edges: [
        {
          ...first,
          explanation: {
            ...analyzed,
            branches: [
              { conditions: ["ok"], target: { kind: "state", state: "done" } },
              { conditions: ["!(ok)"], target: { kind: "state", state: "busy" } },
            ],
          },
        },
      ],
    } as unknown as VizMachine;
    const graph = renderGraph(document, split, { select: () => undefined });
    const edge = graph.querySelector('g.edge[data-edge-id="idle-go-busy"]');
    expect(edge?.querySelector(".edge-condition")?.textContent).toBe("else");
    expect(edge?.getAttribute("aria-label")).toBe("idle on go to busy, else");
  });

  test("a middle arm reads as else if in its aria-label", () => {
    const [first] = guarded.edges;
    const split = {
      ...guarded,
      edges: [
        {
          ...first,
          explanation: {
            ...analyzed,
            branches: [
              { conditions: ["ok"], target: { kind: "state", state: "done" } },
              { conditions: ["!(ok)", "late"], target: { kind: "state", state: "busy" } },
              { conditions: ["!(ok)", "!(late)"], target: { kind: "state", state: "idle" } },
            ],
          },
        },
      ],
    } as unknown as VizMachine;
    const graph = renderGraph(document, split, { select: () => undefined });
    const edge = graph.querySelector('g.edge[data-edge-id="idle-go-busy"]');
    expect(edge?.querySelector(".edge-condition")?.textContent).toBe("else if late");
    expect(edge?.getAttribute("aria-label")).toBe("idle on go to busy, else if late");
  });

  test("a condition that only starts with the letters else reads with when", () => {
    const [first] = guarded.edges;
    const split = {
      ...guarded,
      edges: [
        {
          ...first,
          explanation: {
            ...analyzed,
            branches: [
              { conditions: ["elsewhere"], target: { kind: "state", state: "busy" } },
              { conditions: ["!(elsewhere)"], target: { kind: "state", state: "done" } },
            ],
          },
        },
      ],
    } as unknown as VizMachine;
    const graph = renderGraph(document, split, { select: () => undefined });
    const edge = graph.querySelector('g.edge[data-edge-id="idle-go-busy"]');
    expect(edge?.getAttribute("aria-label")).toBe("idle on go to busy when elsewhere");
  });
});

describe("renderGraph transition label", () => {
  const go: VizMachine = {
    ...machine,
    edges: [
      {
        id: "idle-submitWWW-busy",
        from: "idle",
        event: "submitWWW",
        to: "busy",
        kind: "transition",
        origin: "declared",
        emits: [],
        contexts: [],
        explanation: null,
        doc: null,
        coverage: null,
        tested: null,
      },
    ],
  };

  const withHelp = (details?: (id: string) => void, select = () => undefined) => {
    const root = document.createElement("div");
    root.append(renderGraph(document, go, { select, ...(details ? { details } : {}) }));
    return root;
  };
  const edgeId = "idle-submitWWW-busy";

  test("one ? follows its arrow's group, outside it, with its centre in the label box", () => {
    const root = withHelp(() => undefined);
    const helps = root.querySelectorAll("[data-details-edge]");
    expect(helps).toHaveLength(1);
    const help = helps[0];
    const arrow = root.querySelector(`[data-edge-id="${edgeId}"]`);
    expect(arrow?.nextElementSibling).toBe(help);
    expect(arrow?.contains(help ?? null)).toBe(false);
    const label = placeMachine(go).edges[0]?.label;
    const circle = help?.querySelector(".ring");
    const cx = Number(circle?.getAttribute("cx"));
    const cy = Number(circle?.getAttribute("cy"));
    expect(Math.abs(cx - (label?.x ?? 0))).toBeLessThan((label?.width ?? 0) / 2);
    expect(Math.abs(cy - (label?.y ?? 0))).toBeLessThan((label?.height ?? 0) / 2);
  });

  test("the ? sits right of the label's text, inside its box, on the first line", () => {
    const ring = withHelp(() => undefined).querySelector("[data-details-edge] .ring");
    const placed = placeMachine(go).edges[0];
    const cx = Number(ring?.getAttribute("cx"));
    const r = Number(ring?.getAttribute("r"));
    expect(cx - r).toBeGreaterThanOrEqual((placed?.text.x ?? 0) + textWidth("submitWWW") / 2);
    expect(cx + r).toBeLessThanOrEqual((placed?.label.x ?? 0) + (placed?.label.width ?? 0) / 2);
    expect(Number(ring?.getAttribute("cy"))).toBe(placed?.text.y);
    const mark = withHelp(() => undefined).querySelector("[data-details-edge] text");
    expect(Number(mark?.getAttribute("y"))).toBe((placed?.text.y ?? 0) + 3);
  });

  test("no ? is drawn without a details callback", () => {
    expect(withHelp().querySelector("[data-details-edge]")).toBeNull();
  });

  test("Enter on the ? calls details, not select", () => {
    const details: string[] = [];
    const selected: string[] = [];
    const root = withHelp(
      (id) => details.push(id),
      () => void selected.push("x") as undefined,
    );
    root
      .querySelector("[data-details-edge]")
      ?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    expect(details).toEqual([edgeId]);
    expect(selected).toEqual([]);
  });

  test("draws the text right of the lock slot and the lock inside it", () => {
    const root = document.createElement("div");
    root.append(
      renderGraph(document, go, {
        select: () => undefined,
      }),
    );
    const placed = placeMachine(go).edges[0];
    const text = root.querySelector('[data-edge-id="idle-submitWWW-busy"] text');
    expect(Number(text?.getAttribute("x"))).toBe(placed?.text.x);
    const spans = [...(text?.querySelectorAll("tspan") ?? [])];
    expect(spans.length).toBeGreaterThan(0);
    for (const span of spans) expect(Number(span.getAttribute("x"))).toBe(placed?.text.x);
    expect(Number(text?.getAttribute("y"))).toBe((placed?.text.y ?? 0) + 4);
    expect(placed?.text.x).toBe((placed?.label.x ?? 0) + (LOCK_SLOT - HELP_SLOT) / 2);
    markExplore(root, { machine: go, blocked: new Map([["idle-submitWWW-busy", "no"]]) });
    const lock = Number(root.querySelector(".blocked-lock rect")?.getAttribute("x"));
    const textLeft = (placed?.text.x ?? 0) - textWidth("submitWWW") / 2;
    const boxLeft = (placed?.label.x ?? 0) - (placed?.label.width ?? 0) / 2;
    expect(lock).toBeGreaterThanOrEqual(boxLeft);
    expect(lock + 8 + 4).toBeLessThanOrEqual(textLeft);
  });
});

describe("renderGraph region title", () => {
  test("starts inside the region's left edge so live text of any length stays anchored there", () => {
    const pooled: VizMachine = {
      ...machine,
      regions: ["workers"],
      maps: ["workers"],
      states: [{ ...state("workers.working", true), region: "workers" }],
    };
    const graph = renderGraph(document, pooled, {
      select: () => undefined,
    });
    const rect = graph.querySelector("g.region > rect");
    const text = graph.querySelector("g.region > text");
    const left = Number(rect?.getAttribute("x"));
    expect(Number(text?.getAttribute("x"))).toBe(left + 12);
    expect(text?.getAttribute("text-anchor")).toBeNull();
  });
});

describe("renderGraph state inside", () => {
  test("the name and each chip are drawn from the layout's boxes", () => {
    const busy = { ...state("busy", false), effects: [{ name: "ping", sends: [] }] };
    const withChips: VizMachine = { ...machine, states: [state("idle", true), busy] };
    const graph = renderGraph(document, withChips, {
      select: () => undefined,
    });
    const placed = placeMachine(withChips).nodes.find((node) => node.id === "busy");
    if (placed?.kind !== "state") throw new Error("not a state");
    const group = graph.querySelector('[data-node-id="busy"]');
    expect(group?.querySelector(":scope > text")?.getAttribute("y")).toBe(
      String(placed.label.y + 4),
    );
    const chip = placed.chips[0];
    const rect = group?.querySelector(".chip rect");
    expect(rect?.getAttribute("y")).toBe(String((chip?.y ?? 0) - (chip?.height ?? 0) / 2));
    expect(rect?.getAttribute("width")).toBe(String(chip?.width));
    expect(rect?.getAttribute("height")).toBe(String(chip?.height));
  });
});

describe("renderGraph state inside: every drawn position comes from the boxes", () => {
  test("name x, chip rect x and chip text sit on the layout's boxes", () => {
    const busy = {
      ...state("busy", false),
      effects: [
        { name: "ping", sends: [] },
        { name: "pong", sends: null },
      ],
    };
    const withChips: VizMachine = { ...machine, states: [state("idle", true), busy] };
    const graph = renderGraph(document, withChips, {
      select: () => undefined,
    });
    const placed = placeMachine(withChips).nodes.find((node) => node.id === "busy");
    if (placed?.kind !== "state") throw new Error("not a state");
    const group = graph.querySelector('[data-node-id="busy"]');
    expect(group?.querySelector(":scope > text")?.getAttribute("x")).toBe(String(placed.label.x));
    const chips = [...(group?.querySelectorAll(".chip") ?? [])];
    expect(chips).toHaveLength(2);
    for (const [index, chip] of chips.entries()) {
      const box = placed.chips[index];
      if (box === undefined) throw new Error("no box");
      const rect = chip.querySelector("rect");
      expect(rect?.getAttribute("x")).toBe(String(box.x - box.width / 2));
      const text = chip.querySelector("text");
      expect(text?.getAttribute("x")).toBe(String(box.x));
      expect(text?.getAttribute("y")).toBe(String(box.y + 4));
    }
  });
});

describe("renderGraph worker row", () => {
  test("a state of an actor map draws a hidden rect.worker-row on its box; other states none", () => {
    const pooled: VizMachine = {
      ...machine,
      regions: ["p"],
      maps: ["p"],
      states: [state("idle", true), { ...state("p.free", false), region: "p" }],
    };
    const graph = renderGraph(document, pooled, {
      select: () => undefined,
    });
    const placed = placeMachine(pooled).nodes.find((node) => node.id === "p.free");
    if (placed?.kind !== "state" || placed.workers === undefined) throw new Error("no row");
    const row = graph.querySelector('[data-node-id="p.free"] > rect.worker-row');
    expect(row?.getAttribute("aria-hidden")).toBe("true");
    expect(row?.getAttribute("x")).toBe(String(placed.workers.x - placed.workers.width / 2));
    expect(row?.getAttribute("y")).toBe(String(placed.workers.y - placed.workers.height / 2));
    expect(row?.getAttribute("width")).toBe(String(placed.workers.width));
    expect(row?.getAttribute("height")).toBe(String(placed.workers.height));
    expect(graph.querySelector('[data-node-id="idle"] rect.worker-row')).toBeNull();
  });
});

describe("arrow hit area", () => {
  test("every arrow has one transparent hit path with the drawn path's d", () => {
    const withEdge = {
      ...machine,
      edges: [
        {
          id: "idle-go-busy",
          from: "idle",
          event: "go",
          to: "busy",
          kind: "transition",
          origin: "declared",
          emits: [],
          contexts: [],
          explanation: null,
          doc: null,
          coverage: null,
          tested: null,
        },
      ],
    } as VizMachine;
    const doc = renderGraph(document, withEdge, { select: () => undefined });
    const groups = [...doc.querySelectorAll("g[data-edge-id]")];
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      const hits = group.querySelectorAll("path.hit");
      expect(hits).toHaveLength(1);
      const drawn = group.querySelector("path:not(.hit)");
      expect(hits[0]?.getAttribute("d")).toBe(drawn?.getAttribute("d"));
    }
  });
});

const shop = shopMachines.machineOf({
  states: [
    shopMachines.stateOf("inCart", { initial: true }),
    shopMachines.stateOf("chargingCard", { group: "payment" }),
    shopMachines.stateOf("confirming", { group: "payment" }),
    shopMachines.stateOf("sent", { final: true }),
  ],
  edges: [
    shopMachines.edgeOf("inCart", { event: "checkout", to: "chargingCard" }),
    shopMachines.edgeOf("confirming", { event: "confirmed", to: "sent" }),
    shopMachines.edgeOf("confirming", { event: "declined", to: "inCart" }),
  ],
});
const checkout = foldGroups(shop);

/** Every drawn arrow as `from>to`. */
function edgeEnds(graph: Element): string[] {
  return [...graph.querySelectorAll("g.edge")].map((edge) => {
    const source = edge.getAttribute("data-from");
    const target = edge.getAttribute("data-to");
    return `${source}>${target}`;
  });
}

describe("renderGraph group node", () => {
  test("draws the group with a glyph, its size, enter and its edges", () => {
    const graph = renderGraph(document, checkout, {
      select: () => undefined,
      enter: () => undefined,
    });
    const node = graph.querySelector('g.machine-node[data-group="payment"]');
    expect({
      nodes: graph.querySelectorAll("g.machine-node").length,
      state: node?.querySelector("g.state.machine")?.getAttribute("data-node-id"),
      label: node?.querySelector("g.state")?.getAttribute("aria-label"),
      glyph: node?.querySelectorAll("g.state .machine-glyph rect").length,
      name: node?.querySelector("g.state .machine-name")?.textContent,
      enter: node?.querySelector(":scope > .machine-enter")?.getAttribute("aria-label"),
      edges: edgeEnds(graph),
    }).toEqual({
      nodes: 1,
      state: "@payment",
      label: "group payment, 2 states: chargingCard, confirming",
      glyph: 2,
      name: "2 states",
      enter: "enter group payment",
      edges: ["inCart>@payment", "@payment>sent", "@payment>inCart"],
    });
  });

  test("enter calls back with the group, by click and by key, and selects nothing", () => {
    const entered: EnteredGroup[] = [];
    const selected: Selection[] = [];
    const graph = renderGraph(document, checkout, {
      select: (selection) => selected.push(selection),
      enter: (group) => entered.push(group),
    });
    const enter = graph.querySelector(".machine-enter");
    enter?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    enter?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    const payment = { node: "@payment", name: "payment" };
    expect({ entered, selected }).toEqual({ entered: [payment, payment], selected: [] });
  });

  test("without an enter callback the node draws no enter control", () => {
    const graph = renderGraph(document, checkout, { select: () => undefined });
    expect({
      nodes: graph.querySelectorAll("g.machine-node").length,
      enter: graph.querySelectorAll(".machine-enter").length,
    }).toEqual({ nodes: 1, enter: 0 });
  });
});

describe("renderGraph of a group entered", () => {
  const view = groupMachine(shop, { group: "@payment" }) ?? shop;

  test("a stub goes back where a leave callback is given, and is plain without one", () => {
    const left: string[] = [];
    const selected: Selection[] = [];
    const graph = renderGraph(document, view, {
      select: (selection) => selected.push(selection),
      leave: (stub) => left.push(stub),
    });
    const plain = renderGraph(document, view, { select: () => undefined });
    const stub = graph.querySelector('g.state.stub[data-node-id="sent"]');
    stub?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect({
      stubs: [...graph.querySelectorAll("g.state.stub")].map((each) =>
        each.getAttribute("data-node-id"),
      ),
      left,
      selected,
      plain: plain.querySelector("g.state.stub")?.getAttribute("role") ?? undefined,
      title: plain.querySelector("g.state.stub > title")?.textContent,
    }).toEqual({
      stubs: ["inCart", "sent"],
      left: ["sent"],
      selected: [],
      plain: undefined,
      title: "inCart is outside group payment.",
    });
  });
});

describe("group node styles", () => {
  test("the row is drawn at the 11px the layout measures it with", () => {
    const style = document.createElement("style");
    style.textContent = readFileSync(join(import.meta.dirname, "viewer.css"), "utf8");
    const root = document.createElement("div");
    root.className = "viz";
    root.append(renderGraph(document, checkout, { select: () => undefined }));
    document.body.append(style, root);
    const name = root.querySelector(".machine-name");
    const shown = name === null ? undefined : getComputedStyle(name).fontSize;
    root.remove();
    style.remove();
    expect(shown).toBe("11px");
  });
});

/** Six long machines in a chain, with a retry from station 4 to 2 and from station 6 to 3. */
function crossingBoard(): VizMachine {
  const whole: VizMachine = JSON.parse(
    readFileSync(join(import.meta.dirname, "reference", "justus-whole-app.json"), "utf8"),
  );
  if (whole.fuzz === null) throw new Error("reference is fuzzed");
  const names: string[] = [];
  for (let index = 1; index <= 6; index++) {
    const number = String(index).padStart(2, "0");
    names.push(`station-${number}-line-workflow`);
  }
  const messages: VizFuzzMessage[] = [];
  for (let index = 0; index < names.length - 1; index++) {
    messages.push({ from: names[index] ?? "", event: "next", to: names[index + 1] ?? "" });
  }
  messages.push({ from: names[3] ?? "", event: "retry", to: names[1] ?? "" });
  messages.push({ from: names[5] ?? "", event: "retry", to: names[2] ?? "" });
  return { ...whole, id: "line", actors: names, fuzz: { ...whole.fuzz, messages } };
}

describe("the flow board's box names", () => {
  test("a box names its own part and opens the part the caller maps it to", () => {
    const board = crossingBoard();
    const flow = flowOfBoard(board);
    const opened: string[] = [];
    const svg = renderBoard(document, {
      flow,
      width: 702.2222,
      open: (name) => opened.push(name),
      partKey: (name) => (name === board.id ? "" : `part-${name}`),
    });
    const box = svg.querySelector<SVGGElement>(`g.part[data-part="part-${flow.machines[1]}"]`);
    expect(box).not.toBeNull();
    box?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(opened).toEqual([flow.machines[1]]);
  });
});

describe("the flow board's halos", () => {
  test("a forward arrow that a back arrow crosses gets a halo just before its path, and no other does", () => {
    const board = crossingBoard();
    const svg = renderBoard(document, {
      flow: flowOfBoard(board),
      width: 702.2222,
      open: () => undefined,
    });
    const groups = [...svg.querySelectorAll("g.message")];
    const haloed: string[] = [];
    const order: boolean[] = [];
    for (const group of groups) {
      const children = [...group.children];
      const halo = children.findIndex((child) => child.classList.contains("halo"));
      const path = children.findIndex(
        (child) => child.tagName === "path" && !child.classList.contains("halo"),
      );
      if (halo >= 0) haloed.push(group.getAttribute("data-event") ?? "");
      order.push(halo < 0 || halo < path);
    }
    const layout = placeFlow(flowOrder(flowOfBoard(board)), { width: 702.2222 });
    const crossed: string[] = [];
    for (const arrow of layout.arrows) {
      if (!arrow.back && arrow.crossings.length > 0) crossed.push(arrow.handoff.event);
    }
    expect({ haloed, halosFirst: order.every(Boolean) }).toEqual({
      haloed: crossed,
      halosFirst: true,
    });
  });

  test("back arrows are drawn before forward ones, so a forward arrow lies over the back arrow it crosses", () => {
    const svg = renderBoard(document, {
      flow: flowOfBoard(crossingBoard()),
      width: 702.2222,
      open: () => undefined,
    });
    const backs = [...svg.querySelectorAll("g.message")].map((group) =>
      group.hasAttribute("data-back"),
    );
    expect(backs).toEqual([true, true, false, false, false, false, false]);
  });
});
