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

function live(): VizLiveState {
  return {
    state: "idle",
    steps: [],
    last: null,
    after: [],
    timers: [],
    context: {},
    payload: null,
    regions: { child: "child.one", other: "other.one" },
    children: [],
    effectMode: "held",
    waiting: [],
  };
}

function mount(): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  const driver: VizDriver = {
    reset: live,
    step: live,
    listen: () => {},
    dryRun: (calls) => calls.map(() => null),
  };
  mountViewer(root, { schemaVersion: VIZ_SCHEMA_VERSION, machines: [shop] }, { driver });
  return root;
}

function contextKeys(root: HTMLElement): string[] {
  const cells = root.querySelectorAll("[data-tab-panel='context'] [data-context-key]");
  return [...cells].map((cell) => cell.getAttribute("data-context-key") ?? "");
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
