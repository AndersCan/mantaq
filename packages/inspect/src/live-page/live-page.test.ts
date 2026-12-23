// @vitest-environment happy-dom
import { VirtualClock } from "@mantaq/core";
import { join } from "node:path";
import { afterEach, describe, expect, test, vi } from "vite-plus/test";
import { answer as answerMachine } from "../fixtures/answer.ts";
import { checkout as checkoutMachine } from "../fixtures/checkout.ts";
import { stateRouting } from "../fixtures/state-routing.ts";
import { nestedRegions } from "../fixtures/nested-regions.ts";
import { stubborn } from "../fixtures/machine-values.ts";
import { grouped } from "../fixtures/grouped.ts";
import { timed as timedMachine } from "../fixtures/timed.ts";
import { inspectModule, vizDocument } from "../index.ts";
import { mountDriven, mountLiveDriven, takeTargets } from "./live-page.ts";
import { serializeViz } from "@mantaq/viz";
import { sendVia } from "./send-via.ts";

const file = join(import.meta.dirname, "..", "fixtures", "checkout.ts");

interface SetFieldOptions {
  /** How the arrow's edge id ends, e.g. `-answered-accepted`. */
  arrow: string;
  field: string;
  text: string;
}

/** Opens the arrow's Details with its `?` and types into its send form, as a person does. */
function setField(root: HTMLElement, options: SetFieldOptions): void {
  root
    .querySelector(`.graph [data-details-edge$="${options.arrow}"]`)
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const box = root.querySelector<HTMLInputElement>(
    `[data-send-form] [data-value="${options.field}"]`,
  );
  if (box === null) throw new Error(`no ${options.field} box`);
  box.value = options.text;
  box.dispatchEvent(new Event("change", { bubbles: true }));
}

async function groupedText(): Promise<string> {
  const inspected = await inspectModule(join(import.meta.dirname, "..", "fixtures", "grouped.ts"), {
    load: () => Promise.resolve({ grouped }),
    fuzz: false,
  });
  return serializeViz(vizDocument(inspected.machines));
}

/** Clicks `enter` on the payment group node, as a person does. */
function enterPayment(root: HTMLElement): void {
  const enter = root.querySelector('.machine-enter[data-enter-group="@payment"]');
  enter?.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  enter?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

async function documentText(fuzz = false): Promise<string> {
  const inspected = await inspectModule(file, {
    load: async () => ({ checkout: checkoutMachine }),
    fuzz: fuzz ? {} : false,
  });
  return serializeViz(vizDocument(inspected.machines));
}

describe("mountDriven", () => {
  test("mounts the viewer with a live driver for a machine that has a target", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    const create = () => {
      const clock = VirtualClock();
      return { actor: checkoutMachine.create({ clock }).actor, clock };
    };
    mountDriven(root, {
      source: "test",
      text: await documentText(),
      targets: { checkout: create },
    });
    expect(root.querySelector(".graph g.edge.next")).not.toBeNull();
  });

  test("a right-click on a state keeps the browser's own menu", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, { source: "test", text: await documentText(), targets: {} });
    const state = root.querySelector(".state");
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    state?.dispatchEvent(event);
    expect(state).not.toBeNull();
    expect(event.defaultPrevented).toBe(false);
  });

  test("effectMode real runs the machine's effects; default holds them", async () => {
    const text = await documentText();
    const create = () => {
      const clock = VirtualClock();
      return { actor: checkoutMachine.create({ clock }).actor, clock };
    };
    const modeOf = (effectMode?: "real") => {
      const root = document.createElement("div");
      document.body.append(root);
      mountDriven(root, {
        source: "test",
        text,
        targets: { checkout: create },
        ...(effectMode === undefined ? {} : { effectMode }),
      });
      return root.querySelector("[data-live-note]")?.getAttribute("data-effect-mode");
    };
    expect(modeOf("real")).toBe("real");
    expect(modeOf()).toBe("held");
  });

  test("without a target the viewer shows the diagram and Details only", async () => {
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await documentText(), targets: {} });
    expect(root.querySelector(".explore")).toBeNull();
    expect(root.querySelector("[data-send], [data-send-edge]")).toBeNull();
    expect(root.querySelector("[data-tab=details]")).not.toBeNull();
  });

  test("an invalid document lists its issues", () => {
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: "{}", targets: {} });
    expect(root.textContent).toContain("Cannot show test");
  });
});

describe("takeTargets", () => {
  test("a hot-updated module brings the new previewed machines with its targets", () => {
    const targets = {};
    expect(takeTargets({ targets, previewed: ["door"] })).toEqual({ targets, previewed: ["door"] });
  });
});

describe("mountDriven preview", () => {
  const create = () => {
    const clock = VirtualClock();
    return { actor: checkoutMachine.create({ clock }).actor, clock };
  };
  const frameOf = async (preview?: { path: string; machines: string[] }) => {
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: await documentText(),
      targets: { checkout: create },
      ...(preview === undefined ? {} : { preview }),
    });
    return root.querySelector("iframe");
  };

  test("a previewed machine opens on a frame of the preview page with the live state", async () => {
    const frame = await frameOf({ path: "/__mantaq/preview", machines: ["checkout"] });
    const src = new URL(frame?.getAttribute("src") ?? "", "http://x");
    expect(src.pathname).toBe("/__mantaq/preview");
    expect(src.searchParams.get("machine")).toBe("checkout");
    expect(JSON.parse(src.searchParams.get("state") ?? "{}").name).toBe("basicInfo");
  });

  test("the frame carries the whole live state, a title, and stays out of the tab order", async () => {
    const frame = await frameOf({ path: "/__mantaq/preview", machines: ["checkout"] });
    const src = new URL(frame?.getAttribute("src") ?? "", "http://x");
    const state = JSON.parse(src.searchParams.get("state") ?? "{}");
    expect(Object.keys(state).sort()).toEqual(["context", "name", "payload"]);
    expect(state.context).toBeDefined();
    expect(frame?.title).toBe("Screen of checkout: basicInfo");
    expect(frame?.tabIndex).toBe(-1);
  });

  test("clicking a state with Screen open previews it on a copy and keeps the live state", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: await documentText(true),
      targets: { checkout: create },
      preview: { path: "/__mantaq/preview", machines: ["checkout"] },
    });
    root
      .querySelector('[data-node-id="payment"]')
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const src = new URL(root.querySelector("iframe")?.getAttribute("src") ?? "", "http://x");
    expect(JSON.parse(src.searchParams.get("state") ?? "{}").name).toBe("payment");
    expect(root.querySelector(".explore")?.getAttribute("data-current")).toBe("basicInfo");
    expect(root.querySelector("[data-tab-panel=screen]")?.hasAttribute("hidden")).toBe(false);
  });

  test("no frame without a preview, or for a machine that has none", async () => {
    expect(await frameOf()).toBeNull();
    expect(await frameOf({ path: "/p", machines: ["other"] })).toBeNull();
  });
});

describe("mountDriven machines without timers", () => {
  /** The target the page builds for a machine: the page's clock goes into `create`. */
  function target() {
    return () => {
      const clock = VirtualClock();
      return { actor: answerMachine.create({ clock }).actor, clock };
    };
  }

  async function answerText(): Promise<string> {
    const inspected = await inspectModule(
      join(import.meta.dirname, "..", "fixtures", "answer.ts"),
      {
        load: async () => ({ answer: answerMachine }),
        fuzz: false,
      },
    );
    return serializeViz(vizDocument(inspected.machines));
  }

  test("a machine on the clock the page gives it runs live and marks its current state", async () => {
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: await answerText(),
      targets: { answer: target() },
    });
    expect(root.querySelector("[data-live-note]")).not.toBeNull();
    expect(root.querySelector(".explore")?.getAttribute("data-current")).toBe("noAskYet");
    root.remove();
  });
});

describe("mountDriven timers when effects run", () => {
  async function timedText(): Promise<string> {
    const inspected = await inspectModule(join(import.meta.dirname, "..", "fixtures", "timed.ts"), {
      load: async () => ({ timed: timedMachine }),
      fuzz: false,
    });
    return serializeViz(vizDocument(inspected.machines));
  }

  function mountRoot(): HTMLElement {
    history.replaceState(null, "", "/");
    const root = document.createElement("div");
    document.body.append(root);
    return root;
  }

  test("a timer machine on a VirtualClock starts its timer and does not throw", async () => {
    const root = mountRoot();
    mountDriven(root, {
      source: "test",
      text: await timedText(),
      effectMode: "real",
      targets: {
        timed: () => {
          const clock = VirtualClock();
          return { actor: timedMachine.create({ clock }).actor, clock };
        },
      },
    });
    root
      .querySelector<SVGElement>("g.edge.next")
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(root.textContent).toContain("start: idle → waiting");
    expect(root.textContent).not.toContain("VirtualClock");
    expect(root.querySelector("[data-advance-timer]")).not.toBeNull();
    root.remove();
  });
});

describe("mountDriven values", () => {
  test("the answer events send the code the machine is waiting on and the value changed in the send form", async () => {
    const answerFile = join(import.meta.dirname, "..", "fixtures", "answer.ts");
    const inspected = await inspectModule(answerFile, {
      load: async () => ({ answer: answerMachine }),
      fuzz: false,
    });
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument(inspected.machines)),
      targets: {
        answer: () => {
          const clock = VirtualClock();
          return { actor: answerMachine.create({ clock }).actor, clock };
        },
      },
    });
    sendVia(root, "ask");
    setField(root, { arrow: "-answered-accepted", field: "answer", text: "declined" });
    sendVia(root, "answered");
    expect(root.querySelector(".explore")?.getAttribute("data-current")).toBe("declined");
  });
});

describe("mountDriven arrows that land elsewhere", () => {
  test("the declined arrow fires and sends answer declined", async () => {
    const answerFile = join(import.meta.dirname, "..", "fixtures", "answer.ts");
    const inspected = await inspectModule(answerFile, {
      load: async () => ({ answer: answerMachine }),
      fuzz: false,
    });
    history.replaceState(null, "", "/");
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument(inspected.machines)),
      targets: {
        answer: () => {
          const clock = VirtualClock();
          return { actor: answerMachine.create({ clock }).actor, clock };
        },
      },
    });
    sendVia(root, "ask");
    const arrow = (to: string) =>
      root.querySelector<SVGGElement>(`.graph g[data-edge-id$="-answered-${to}"]`);
    arrow("declined")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(root.querySelector(".explore")?.getAttribute("data-current")).toBe("declined");
    expect(root.querySelector("[data-details-sent]")?.textContent).toContain('"answer":"declined"');
    expect(root.querySelector(".blocked-lock")).toBeNull();
  });
});

describe("mountDriven stateRouting", () => {
  test("an arrow that stays in first is locked, says where it stays, and a click sends nothing", async () => {
    const inspected = await inspectModule(
      join(import.meta.dirname, "..", "fixtures", "state-routing.ts"),
      {
        load: async () => ({ stateRouting }),
        fuzz: false,
      },
    );
    history.replaceState(null, "", "/");
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument(inspected.machines)),
      targets: {
        stateRouting: () => {
          const clock = VirtualClock();
          return { actor: stateRouting.create({ clock }).actor, clock };
        },
      },
    });
    const arrow = (to: string) =>
      root.querySelector<SVGGElement>(`.graph g[data-edge-id$="-back-${to}"]`);
    expect(arrow("second")?.querySelector(".blocked-lock")).not.toBeNull();
    arrow("second")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    const id = arrow("second")?.getAttribute("data-edge-id") ?? "";
    root
      .querySelector(`[data-details-edge="${id}"]`)
      ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect({
      note: root.querySelector("[data-blocked-note]")?.textContent,
      title: arrow("second")?.querySelector(":scope > title")?.textContent,
      current: root.querySelector(".explore")?.getAttribute("data-current"),
      steps: root.querySelectorAll(".explore-run > li").length,
    }).toEqual({
      note: "back stays in first, not second",
      title: "back stays in first, not second",
      current: "first",
      steps: 0,
    });
    expect(arrow("first")?.querySelector(".blocked-lock")).toBeNull();
    arrow("first")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(root.querySelector(".explore")?.getAttribute("data-current")).toBe("first");
    expect(root.textContent).toContain("Sent back: stayed in first");
  });

  test("an arrow whose handler throws stays open and a click shows the error", async () => {
    const inspected = await inspectModule(
      join(import.meta.dirname, "..", "fixtures", "nested-regions.ts"),
      {
        load: async () => ({ nestedRegions }),
        fuzz: false,
      },
    );
    history.replaceState(null, "", "/");
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument(inspected.machines)),
      targets: {
        nestedRegions: () => {
          const clock = VirtualClock();
          return { actor: nestedRegions.create({ clock }).actor, clock };
        },
      },
    });
    const boom = root.querySelector<SVGGElement>(
      '.graph g[data-edge-id="worker.ready-boom-worker.running"]',
    );
    expect(boom?.querySelector(".blocked-lock")).toBeNull();
    boom?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(root.textContent).toContain("worker exploded");
  });
});

describe("mountDriven dry run payload", () => {
  test("the dry run sends the code the walk is waiting on, as Send does", async () => {
    const answerFile = join(import.meta.dirname, "..", "fixtures", "answer.ts");
    const inspected = await inspectModule(answerFile, {
      load: async () => ({ answer: answerMachine }),
      fuzz: false,
    });
    history.replaceState(null, "", "/");
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument(inspected.machines)),
      targets: {
        answer: () => {
          const clock = VirtualClock();
          return { actor: answerMachine.create({ clock }).actor, clock };
        },
      },
    });
    setField(root, { arrow: "-ask-waitingForAnswer", field: "code", text: "zz-not-the-example" });
    sendVia(root, "ask");
    const arrow = (to: string) =>
      root.querySelector<SVGGElement>(`.graph g[data-edge-id$="-answered-${to}"]`);
    arrow("declined")?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    expect(root.querySelector(".explore")?.getAttribute("data-current")).toBe("declined");
    expect(root.querySelector("[data-details-sent]")?.textContent).toContain(
      '"code":"zz-not-the-example"',
    );
  });

  test("a value changed in the send form keeps the other arrow locked", async () => {
    const answerFile = join(import.meta.dirname, "..", "fixtures", "answer.ts");
    const inspected = await inspectModule(answerFile, {
      load: async () => ({ answer: answerMachine }),
      fuzz: false,
    });
    history.replaceState(null, "", "/");
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument(inspected.machines)),
      targets: {
        answer: () => {
          const clock = VirtualClock();
          return { actor: answerMachine.create({ clock }).actor, clock };
        },
      },
    });
    sendVia(root, "ask");
    setField(root, { arrow: "-answered-accepted", field: "answer", text: "declined" });
    const arrow = (to: string) =>
      root.querySelector<SVGGElement>(`.graph g[data-edge-id$="-answered-${to}"]`);
    expect({
      note: root.querySelector("[data-blocked-note]")?.textContent,
      accepted: arrow("accepted")?.querySelector(".blocked-lock") !== null,
      declined: arrow("declined")?.querySelector(".blocked-lock") !== null,
    }).toEqual({
      note: "answered goes to declined, not accepted",
      accepted: true,
      declined: false,
    });
  });
});

describe("mountLiveDriven", () => {
  async function failing(fetcher: typeof fetch): Promise<string> {
    const root = document.createElement("div");
    const original = globalThis.fetch;
    globalThis.fetch = fetcher;
    try {
      await mountLiveDriven(root, { source: "/viz.json", targets: {} });
    } finally {
      globalThis.fetch = original;
    }
    return root.textContent ?? "";
  }

  test("a non-OK response lists the issue", async () => {
    expect(
      await failing((async () => new Response("no", { status: 500 })) as typeof fetch),
    ).toContain("HTTP 500");
  });

  test("a network error lists the issue", async () => {
    const down = (async () => {
      throw new Error("down");
    }) as typeof fetch;
    expect(await failing(down)).toContain("network error");
  });
});

/** Clicks the box of `name` on the flow board, as a person does. */
interface BoxOf {
  root: HTMLElement;
  name: string;
}

function openBox(options: BoxOf): void {
  options.root
    .querySelector(`g.part[data-part="${options.name}"]`)
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

/** Clicks `Flow` in the path, back to the board. */
function goBoard(root: HTMLElement): void {
  root.querySelector<HTMLButtonElement>(".focus-path button")?.click();
}

/** The path's crumbs, in order. */
function crumbsOf(root: HTMLElement): string[] {
  return [...root.querySelectorAll(".focus-path li")].map((crumb) => crumb.textContent ?? "");
}

/** The box labels of the flow board, in order. */
function boardLabels(root: HTMLElement): string[] {
  return [...root.querySelectorAll("g.part")].map(
    (box) => box.querySelector("text")?.textContent ?? "",
  );
}

describe("mountDriven with several machines", () => {
  async function twoText(): Promise<string> {
    const doc = JSON.parse(await documentText());
    doc.machines = [doc.machines[0], { ...doc.machines[0], id: "second" }];
    return JSON.stringify(doc);
  }
  /** `checkout` hands its `done` output to `second`, so `second` is box 2. */
  const wired = {
    checkout: { done: [{ to: "second", event: "done", at: "checkout.ts:1" }] },
  };

  test("several machines open on a flow board, numbered by their handoffs", async () => {
    history.replaceState(undefined, "", "?");
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await twoText(), targets: {}, routes: wired });
    expect(boardLabels(root)).toEqual(["1 checkout", "2 second"]);
    expect(root.querySelector(".explore")).toBeNull();
    expect(root.querySelector("nav.machines")).toBeNull();
  });

  test("an unknown ?machine= shows the board", async () => {
    history.replaceState(undefined, "", "?machine=nope");
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await twoText(), targets: {} });
    expect(boardLabels(root)).toEqual(["checkout", "second"]);
  });

  test("a box opens its machine with the trail; Flow returns to the board, focused on that box", async () => {
    history.replaceState(undefined, "", "?");
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, { source: "test", text: await twoText(), targets: {}, routes: wired });
    openBox({ root, name: "second" });
    const opened = crumbsOf(root);
    goBoard(root);
    expect({
      opened,
      board: boardLabels(root),
      focused: document.activeElement === root.querySelector('g.part[data-part="second"]'),
      search: location.search,
    }).toEqual({
      opened: ["Flow", "2 second"],
      board: ["1 checkout", "2 second"],
      focused: true,
      search: "",
    });
    root.remove();
  });

  test("a machine with no handoff opens with its trail and no number", async () => {
    history.replaceState(undefined, "", "?");
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await twoText(), targets: {} });
    openBox({ root, name: "second" });
    expect(crumbsOf(root)).toEqual(["Flow", "second"]);
  });

  test("opening a box stops the board's width redraw and drops the board's classes", async () => {
    const disconnected: number[] = [];
    let created = 0;
    function FakeObserver(): object {
      const index = ++created;
      return {
        observe: () => undefined,
        unobserve: () => undefined,
        disconnect: () => disconnected.push(index),
      };
    }
    const previous = Reflect.get(window, "ResizeObserver");
    Reflect.set(window, "ResizeObserver", FakeObserver);
    history.replaceState(undefined, "", "?");
    const root = document.createElement("div");
    document.body.append(root);
    try {
      mountDriven(root, { source: "test", text: await twoText(), targets: {}, routes: wired });
      const boardClass = root.classList.contains("not-content");
      openBox({ root, name: "second" });
      expect({
        boardClass,
        machineClass: root.classList.contains("not-content"),
        board: disconnected,
      }).toEqual({ boardClass: true, machineClass: false, board: [1] });
    } finally {
      Reflect.set(window, "ResizeObserver", previous);
      root.remove();
    }
  });

  test("?machine= opens that machine with the trail, not the board", async () => {
    history.replaceState(undefined, "", "?machine=second");
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await twoText(), targets: {}, routes: wired });
    expect(crumbsOf(root)).toEqual(["Flow", "2 second"]);
  });

  test("one machine has no board and no trail", async () => {
    history.replaceState(undefined, "", "?");
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await documentText(), targets: {} });
    expect({
      board: boardLabels(root),
      path: root.querySelector(".focus-path") ?? undefined,
    }).toEqual({
      board: [],
      path: undefined,
    });
  });

  test("a focus path inside a machine is dropped by Flow and when another machine opens", async () => {
    history.replaceState(undefined, "", "?machine=grouped");
    const doc = JSON.parse(await groupedText());
    const machines = [doc.machines[0], { ...doc.machines[0], id: "second" }];
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: JSON.stringify({ ...doc, machines }), targets: {} });
    enterPayment(root);
    const entered = crumbsOf(root);
    goBoard(root);
    const afterFlow = crumbsOf(root);
    openBox({ root, name: "second" });
    expect({ entered, afterFlow, crumbs: crumbsOf(root), search: location.search }).toEqual({
      entered: ["Flow", "grouped", "payment"],
      afterFlow: [],
      crumbs: ["Flow", "second"],
      search: "?machine=grouped",
    });
  });
});

describe("mountDriven walk ownership", () => {
  const create = () => {
    const clock = VirtualClock();
    return { actor: checkoutMachine.create({ clock }).actor, clock };
  };
  const current = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(".explore")?.dataset["current"];

  test("a redraw on the same root replays the walk taken there, and the address stays as it was", async () => {
    history.replaceState(undefined, "", "?machine=checkout");
    const context = { source: "test", text: await documentText(), targets: { checkout: create } };
    const root = document.createElement("div");
    mountDriven(root, context);
    sendVia(root);
    const walked = current(root);
    mountDriven(root, context);
    const other = document.createElement("div");
    mountDriven(other, context);
    const shown = { walked, redrawn: current(root), other: current(other) };
    expect({ shown, search: location.search }).toEqual({
      shown: { walked: "shippingAddress", redrawn: "shippingAddress", other: "basicInfo" },
      search: "?machine=checkout",
    });
  });

  test("a redraw keeps the group entered and the step taken inside it", async () => {
    history.replaceState(undefined, "", "?machine=grouped");
    function live() {
      const clock = VirtualClock();
      return { actor: grouped.create({ clock }).actor, clock };
    }
    const targets = { grouped: live };
    const context = { source: "test", text: await groupedText(), targets };
    const root = document.createElement("div");
    mountDriven(root, context);
    enterPayment(root);
    sendVia(root);
    const walked = current(root);
    mountDriven(root, context);
    const crumbs = [...root.querySelectorAll(".focus-path li")].map((crumb) => crumb.textContent);
    expect({ walked, redrawn: current(root), crumbs }).toEqual({
      walked: "chargingCard",
      redrawn: "chargingCard",
      crumbs: ["grouped", "payment"],
    });
  });

  test("a walk on a machine the document no longer holds gives way to the link", async () => {
    history.replaceState(undefined, "", "?");
    const doc = JSON.parse(await documentText());
    const root = document.createElement("div");
    const machines = [doc.machines[0], { ...doc.machines[0], id: "second" }];
    const targets = { checkout: create, second: create };
    mountDriven(root, { source: "test", text: JSON.stringify({ ...doc, machines }), targets });
    openBox({ root, name: "second" });
    sendVia(root);
    mountDriven(root, { source: "test", text: JSON.stringify(doc), targets: { checkout: create } });
    expect(current(root)).toBe("basicInfo");
  });
});

describe("mountDriven runs by name", () => {
  const create = () => {
    const clock = VirtualClock();
    return { actor: checkoutMachine.create({ clock }).actor, clock };
  };
  const current = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(".explore")?.dataset["current"];
  const basic = {
    kind: "event",
    event: "submitBasicInfo",
    payload: { email: "a@b.c", name: "A" },
  };

  async function withRuns(): Promise<string> {
    const doc = JSON.parse(await documentText());
    doc.machines = [
      { ...doc.machines[0], runs: [{ name: "gives basic info", steps: [basic] }] },
      { ...doc.machines[0], id: "second" },
    ];
    return JSON.stringify(doc);
  }

  test("?machine=&run= opens at the run's end and leaves the address bar alone", async () => {
    history.replaceState(null, "", "?machine=checkout&run=gives%20basic%20info");
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await withRuns(), targets: { checkout: create } });
    expect(current(root)).toBe("shippingAddress");
    expect(location.search).toBe("?machine=checkout&run=gives%20basic%20info");
  });

  test("switching machine opens the other at its start, not at the link's run", async () => {
    history.replaceState(null, "", "?machine=checkout&run=gives%20basic%20info");
    const root = document.createElement("div");
    const targets = { checkout: create, second: create };
    mountDriven(root, { source: "test", text: await withRuns(), targets });
    goBoard(root);
    openBox({ root, name: "second" });
    expect(current(root)).toBe("basicInfo");
    expect(root.querySelector("[data-run-missing]")).toBeNull();
  });

  test("the run the page names opens at its end", async () => {
    history.replaceState(undefined, "", "?machine=checkout");
    const root = document.createElement("div");
    mountDriven(root, {
      source: "test",
      text: await withRuns(),
      targets: { checkout: create },
      run: "gives basic info",
    });
    expect(current(root)).toBe("shippingAddress");
  });

  test("a step taken wins over the run the page names on a redraw", async () => {
    history.replaceState(undefined, "", "?machine=checkout");
    const root = document.createElement("div");
    const context = { source: "test", text: await withRuns(), targets: { checkout: create } };
    mountDriven(root, context);
    sendVia(root);
    const walked = current(root);
    mountDriven(root, { ...context, run: "nope" });
    expect(current(root)).toBe(walked);
    expect(root.querySelector("[data-run-missing]")).toBeNull();
  });

  test("a run in the address wins over the run the page names", async () => {
    history.replaceState(null, "", "?machine=checkout&run=other");
    const root = document.createElement("div");
    mountDriven(root, {
      source: "test",
      text: await withRuns(),
      targets: { checkout: create },
      run: "gives basic info",
    });
    expect(current(root)).toBe("basicInfo");
    expect(root.querySelector("[data-run-missing]")).not.toBeNull();
  });

  test("picking another machine opens its start, not the run the page names", async () => {
    history.replaceState(undefined, "", "?machine=checkout");
    const root = document.createElement("div");
    mountDriven(root, {
      source: "test",
      text: await withRuns(),
      targets: { checkout: create },
      run: "gives basic info",
    });
    goBoard(root);
    openBox({ root, name: "second" });
    expect(root.querySelector("[data-run-missing]")).toBeNull();
  });

  test("run= without machine shows the board with no notice", async () => {
    history.replaceState(null, "", "?run=gives%20basic%20info");
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: await withRuns(), targets: { checkout: create } });
    expect(boardLabels(root)).toEqual(["checkout", "second"]);
    openBox({ root, name: "checkout" });
    expect(current(root)).toBe("basicInfo");
    expect(root.querySelector("[data-run-missing]")).toBeNull();
  });
});

describe("a link naming several machines", () => {
  const create = () => {
    const clock = VirtualClock();
    return { actor: checkoutMachine.create({ clock }).actor, clock };
  };
  const current = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(".explore")?.dataset["current"];
  const basic = {
    kind: "event",
    event: "submitBasicInfo",
    payload: { email: "a@b.c", name: "A" },
  };

  async function twoDocuments(): Promise<[string, string]> {
    const doc = JSON.parse(await documentText());
    const run = { name: "gives basic info", steps: [basic] };
    const first = { ...doc, machines: [{ ...doc.machines[0], runs: [run] }] };
    const second = { ...doc, machines: [{ ...doc.machines[0], id: "second", runs: [run] }] };
    return [JSON.stringify(first), JSON.stringify(second)];
  }

  test("each viewer opens the run on the machine it holds", async () => {
    const search = "?machine=checkout&machine=second&run=gives%20basic%20info";
    history.replaceState(null, "", search);
    const [first, second] = await twoDocuments();
    const targets = { checkout: create, second: create };
    const one = document.createElement("div");
    const two = document.createElement("div");
    mountDriven(one, { source: "test", text: first, targets });
    mountDriven(two, { source: "test", text: second, targets });
    expect(current(one)).toBe("shippingAddress");
    expect(current(two)).toBe("shippingAddress");
    expect(location.search).toBe(search);
  });

  test("a viewer holding none of them opens at its start", async () => {
    history.replaceState(null, "", "?machine=x&machine=y&run=gives%20basic%20info");
    const [first] = await twoDocuments();
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: first, targets: { checkout: create } });
    expect(current(root)).toBe("basicInfo");
  });

  test("a viewer holding only a later name opens that one", async () => {
    history.replaceState(null, "", "?machine=x&machine=second&machine=x&run=gives%20basic%20info");
    const [, second] = await twoDocuments();
    const root = document.createElement("div");
    mountDriven(root, { source: "test", text: second, targets: { second: create } });
    expect(current(root)).toBe("shippingAddress");
  });
});

describe("mountDriven: a machine(...) built on a clock it was not given", () => {
  test("is drawn but not live, so no time control moves the wrong clock", async () => {
    const inspected = await inspectModule(
      join(import.meta.dirname, "..", "fixtures", "machine-values.ts"),
      {
        load: async () => ({ stubborn }),
        fuzz: false,
      },
    );
    // The target exactly as targetsSource emits it for a machine export.
    const target = () => {
      const clock = VirtualClock();
      const made = stubborn.create({ clock });
      return { actor: made.actor, clock, made };
    };
    history.replaceState(null, "", "?machine=stubborn");
    const root = document.createElement("div");
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument(inspected.machines)),
      targets: { stubborn: target },
    });
    history.replaceState(null, "", "?");
    expect(root.querySelector(".explore")).toBeNull();
    expect(root.querySelector("[data-tab=details]")).not.toBeNull();
  });
});

interface FailureOptions {
  body: string;
  contentType: string;
}

function failure(status: number, options: FailureOptions): Response {
  return new Response(options.body, {
    status,
    headers: { "content-type": options.contentType },
  });
}

describe("mountLiveDriven when the viz.json request fails", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function rootElement(): HTMLElement {
    const root = document.createElement("div");
    document.body.append(root);
    return root;
  }

  test("a plain-text error body is shown under its HTTP status", async () => {
    vi.stubGlobal("fetch", async () =>
      failure(500, { body: "door.machine.ts: boom", contentType: "text/plain; charset=utf-8" }),
    );
    const root = rootElement();
    await mountLiveDriven(root, { source: "/__mantaq/viz.json", targets: {} });
    expect(root.textContent).toContain("HTTP 500: door.machine.ts: boom");
  });

  test("an HTML error page from a static host is not shown as the message", async () => {
    vi.stubGlobal("fetch", async () =>
      failure(404, { body: "<title>Not found</title>", contentType: "text/html" }),
    );
    const root = rootElement();
    await mountLiveDriven(root, { source: "/__mantaq/viz.json", targets: {} });
    expect(root.textContent).toContain("$: HTTP 404");
    expect(root.textContent).not.toContain("Not found");
  });

  test("when two loads overlap, an older failure that lands last does not replace the newer one", async () => {
    let calls = 0;
    let releaseFirst: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", () => {
      calls += 1;
      if (calls === 1) {
        return new Promise<Response>((resolve) => {
          releaseFirst = resolve;
        });
      }
      return Promise.resolve(failure(500, { body: "newer", contentType: "text/plain" }));
    });
    const root = rootElement();
    const older = mountLiveDriven(root, { source: "/__mantaq/viz.json", targets: {} });
    await mountLiveDriven(root, { source: "/__mantaq/viz.json", targets: {} });
    releaseFirst(failure(500, { body: "older", contentType: "text/plain" }));
    await older;
    expect(root.textContent).toContain("HTTP 500: newer");
    expect(root.textContent).not.toContain("older");
  });
});
