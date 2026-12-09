// @vitest-environment happy-dom
import { afterEach, expect, test } from "vite-plus/test";
import type {
  VizDriver,
  VizEdge,
  VizField,
  VizLiveState,
  VizMachine,
  VizState,
} from "../schema.ts";
import { mountViewer } from "./embed.ts";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";

function fieldOf(name: string): VizField {
  return {
    name,
    type: "string",
    optional: false,
    doc: null,
    input: "text",
    choices: [],
    sample: "s",
  };
}

function stateOf(id: string): VizState {
  return {
    id,
    label: id,
    region: id.includes(".") ? id.slice(0, id.indexOf(".")) : null,
    initial: false,
    final: false,
    effects: [],
    coverage: null,
    tested: null,
    doc: null,
  };
}

interface EdgeOptions {
  from: string;
  event: string;
  target: string;
}

function edgeOf(options: EdgeOptions): VizEdge {
  const { from, event, target } = options;
  return {
    id: `${from}-${event}-${target}`,
    from,
    event,
    to: target,
    kind: "transition",
    origin: "declared",
    emits: [],
    contexts: [],
    explanation: null,
    doc: null,
    coverage: null,
    tested: null,
  };
}

/** The root declares `page`; its region `child` declares `error` and `asks`, `other` declares none. */
const shop: VizMachine = {
  id: "shop",
  initial: "idle",
  regions: ["child", "other"],
  maps: [],
  actors: ["child", "other"],
  states: [
    { ...stateOf("idle"), initial: true },
    { ...stateOf("child.one"), initial: true },
    stateOf("child.two"),
    { ...stateOf("other.one"), initial: true },
    stateOf("other.two"),
  ],
  events: [
    { id: "go", internal: false, doc: null, payload: null },
    { id: "stop", internal: false, doc: null, payload: null },
  ],
  outputs: [],
  partOutputs: {},
  partContext: { child: [fieldOf("error"), fieldOf("asks")] },
  context: [fieldOf("page")],
  edges: [
    edgeOf({ from: "child.one", event: "go", target: "child.two" }),
    edgeOf({ from: "other.one", event: "stop", target: "other.two" }),
  ],
  fuzz: null,
  runs: [],
};

afterEach(() => document.body.replaceChildren());

/** The live state of `machine` at rest: each region in its first state. */
function live(machine: VizMachine): VizLiveState {
  return {
    state: "idle",
    steps: [],
    last: null,
    after: [],
    timers: [],
    context: { page: "home" },
    payload: null,
    regions: Object.fromEntries(machine.regions.map((region) => [region, `${region}.one`])),
    children: [],
    effectMode: "held",
    waiting: [],
  };
}

function mount(machine: VizMachine = shop): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  const driver: VizDriver = {
    reset: () => live(machine),
    step: () => live(machine),
    listen: () => {},
    dryRun: (calls) => calls.map(() => null),
  };
  mountViewer(root, { schemaVersion: VIZ_SCHEMA_VERSION, machines: [machine] }, { driver });
  return root;
}

function contextKeys(root: HTMLElement): string[] {
  const cells = root.querySelectorAll("[data-tab-panel='context'] [data-context-key]");
  return [...cells].map((cell) => cell.getAttribute("data-context-key") ?? "");
}

interface OpenOptions {
  part: string;
}

function open(root: HTMLElement, options: OpenOptions): void {
  root
    .querySelector(`g.part[data-part="${options.part}"]`)
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

function back(root: HTMLElement): void {
  const crumbs = [...root.querySelectorAll<HTMLElement>(".focus-path li > *")];
  crumbs.find((each) => each.textContent === "shop")?.click();
}

test("an opened part's Context tab lists the part's own fields, not the root's", () => {
  const root = mount();
  const before = contextKeys(root);
  root
    .querySelector('g.part[data-part="child"]')
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect({ before, opened: contextKeys(root) }).toEqual({
    before: ["page"],
    opened: ["error", "asks"],
  });
});

test("live: opening a part then going back shows the root's live context again", () => {
  const root = mount();
  const before = contextKeys(root);
  open(root, { part: "child" });
  const opened = contextKeys(root);
  back(root);
  expect({ before, opened, back: contextKeys(root) }).toEqual({
    before: ["page"],
    opened: ["error", "asks"],
    back: ["page"],
  });
});

test("a part with no entry leaves the Context tab out", () => {
  const root = mount();
  open(root, { part: "other" });
  expect(root.querySelector("[data-tab='context'], [data-tab-panel='context']")).toBeNull();
});

test("a part named like an Object.prototype key with no entry does not crash the viewer", () => {
  const named: VizMachine = {
    ...shop,
    regions: ["child", "constructor"],
    actors: ["child", "constructor"],
    states: shop.states.map((state) =>
      state.id.startsWith("other.")
        ? { ...state, id: state.id.replace("other.", "constructor."), region: "constructor" }
        : state,
    ),
    edges: [
      shop.edges[0],
      { ...shop.edges[1], id: "c-stop", from: "constructor.one", to: "constructor.two" },
    ],
  };
  const root = mount(named);
  expect(() => open(root, { part: "constructor" })).not.toThrow();
  expect(contextKeys(root)).toEqual([]);
});

test("live: an opened part's Context tab does not promise values a running driver never shows", () => {
  const root = mount();
  open(root, { part: "child" });
  const text = root.querySelector("[data-tab-panel='context']")?.textContent ?? "";
  expect(text).not.toContain("A live run shows their values");
});

test("with a driver running, an opened part's Context tab does not promise live values it never shows", () => {
  const root = mount();
  root
    .querySelector('g.part[data-part="child"]')
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  const tab = root.querySelector("[data-tab-panel='context'] .explore-context");
  expect(tab?.textContent ?? "").not.toContain("A live run shows their values.");
});

test("an opened part does not show the root's live context as its own", () => {
  const root = mount();
  const before = contextKeys(root);
  root
    .querySelector('g.part[data-part="child"]')
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect({ before, opened: contextKeys(root) }).toEqual({
    before: ["page"],
    opened: ["error", "asks"],
  });
});

test("an opened part with no partContext entry shows no fields, not the root's", () => {
  const root = mount();
  root
    .querySelector('g.part[data-part="other"]')
    ?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  expect(contextKeys(root)).toEqual([]);
});
