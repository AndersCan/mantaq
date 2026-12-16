// @vitest-environment happy-dom
import { describe, expect, test } from "vite-plus/test";
import { createStatusLine } from "./status-line.ts";
import type { VizDocument, VizWatchMessage } from "../../schema.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import type { WatchNotice } from "../watch/mount-watch.ts";

const SOURCE = "https://app.example.test/watch";
const AT = new Date(2026, 11, 13, 9, 5, 7);
const LATER = new Date(2026, 11, 13, 9, 6, 0);

const shop = machineOf({
  states: [
    stateOf("inCart", { initial: true }),
    stateOf("paying"),
    stateOf("done", { final: true }),
  ],
  edges: [
    edgeOf("__initial__", { event: "", to: "inCart", kind: "initial" }),
    edgeOf("inCart", { event: "checkout", to: "paying" }),
    edgeOf("paying", { event: "paid", to: "done" }),
  ],
});
const doc: VizDocument = { schemaVersion: VIZ_SCHEMA_VERSION, machines: [shop] };
const open: VizWatchMessage = { kind: "open", viz: doc };

const lostRetrying: WatchNotice = { kind: "lost", retrying: true };
const lostGaveUp: WatchNotice = { kind: "lost", retrying: false };
const unreadable: WatchNotice = { kind: "unreadable", issues: [] };

interface StepOptions {
  machine?: string;
}

/** A step of `shop` (or `options.machine`) whose current state is `state`. */
function step(state: string, options: StepOptions = {}): VizWatchMessage {
  const machine = options.machine ?? "shop";
  const text = `{"kind":"step","machine":${JSON.stringify(machine)},"last":null,"after":[],"state":{"state":${JSON.stringify(state)},"regions":{},"children":[],"context":{},"payload":null}}`;
  const message: VizWatchMessage = JSON.parse(text);
  return message;
}

interface Clock {
  at: Date;
}

interface SetupOptions {
  source?: string;
}

function setup(clock: Clock, options: SetupOptions = {}) {
  const root = document.createElement("div");
  document.body.append(root);
  const line = createStatusLine(root, { source: options.source ?? SOURCE, now: () => clock.at });
  return { root, line };
}

/** Each child of root, as the page shows it. */
function shown(root: HTMLElement) {
  return Array.from(root.children, (child) => ({
    tag: child.tagName,
    cls: child.className,
    role: child.getAttribute("role") ?? undefined,
    watch: child.hasAttribute("data-watch-status"),
    text: child.textContent,
    inside: child.childElementCount,
  }));
}

function lineWith(text: string) {
  return { tag: "P", cls: "run-notice", role: "status", watch: true, text, inside: 0 };
}

describe("createStatusLine", () => {
  test("createStatusLine itself changes nothing in root", () => {
    const { root } = setup({ at: AT });
    expect(shown(root)).toEqual([]);
  });

  test("the line is one p.run-notice with role status and data-watch-status, kept for its whole life", () => {
    const { root, line } = setup({ at: AT });
    line.place();
    const first = root.children[0];
    line.take(unreadable);
    line.place();
    expect(shown(root)).toEqual([
      lineWith(
        "https://app.example.test/watch sent a message this page cannot read; the page and the app may use different mantaq versions.",
      ),
    ]);
    expect(root.children[0]).toBe(first);
  });

  test("starts as waiting: place() shows the waiting text for the source", () => {
    const { root, line } = setup({ at: AT });
    line.place();
    expect(shown(root)).toEqual([
      lineWith("Waiting for https://app.example.test/watch to send its machines."),
    ]);
  });

  test("take(open) on the first connection shows no line, and take places it", () => {
    const { root, line } = setup({ at: AT });
    line.place();
    line.take(open);
    expect(shown(root)).toEqual([]);
  });

  test("lost while retrying shows the time of the loss and that the browser keeps retrying", () => {
    const { root, line } = setup({ at: AT });
    line.take(open);
    line.take(lostRetrying);
    expect(shown(root)).toEqual([
      lineWith(
        "Lost https://app.example.test/watch at 09:05:07; the browser keeps retrying. Nothing after 09:05:07 is shown.",
      ),
    ]);
  });

  test("a loss at midnight shows the time as 00:00:00", () => {
    const { root, line } = setup({ at: new Date(2026, 11, 13, 0, 0, 0) });
    line.take(open);
    line.take(lostRetrying);
    expect(shown(root)).toEqual([
      lineWith(
        "Lost https://app.example.test/watch at 00:00:00; the browser keeps retrying. Nothing after 00:00:00 is shown.",
      ),
    ]);
  });

  test("a loss the browser gave up on shows that the page could not connect", () => {
    const { root, line } = setup({ at: AT });
    line.take(lostGaveUp);
    expect(shown(root)).toEqual([
      lineWith("Could not connect to https://app.example.test/watch. Reload to try again."),
    ]);
  });

  test("a retrying loss before any connection keeps the waiting line", () => {
    const { root, line } = setup({ at: AT });
    line.take(lostRetrying);
    expect(shown(root)).toEqual([
      lineWith("Waiting for https://app.example.test/watch to send its machines."),
    ]);
  });

  test("an open after a loss shows reconnected at the time of that open", () => {
    const clock: Clock = { at: AT };
    const { root, line } = setup(clock);
    line.take(open);
    line.take(lostRetrying);
    clock.at = LATER;
    line.take(open);
    expect(shown(root)).toEqual([
      lineWith("Reconnected at 09:06:00; steps from before are not listed."),
    ]);
  });

  test("an unreadable message shows that the page cannot read it", () => {
    const { root, line } = setup({ at: AT });
    line.take(unreadable);
    expect(shown(root)).toEqual([
      lineWith(
        "https://app.example.test/watch sent a message this page cannot read; the page and the app may use different mantaq versions.",
      ),
    ]);
  });

  test("a step before any open is ignored and the waiting line stays", () => {
    const { root, line } = setup({ at: AT });
    line.take(step("inCart"));
    expect(shown(root)).toEqual([
      lineWith("Waiting for https://app.example.test/watch to send its machines."),
    ]);
  });

  test("a step into a state the diagram lacks shows that the state is not drawn", () => {
    const { root, line } = setup({ at: AT });
    line.take(open);
    line.take(step("refunded"));
    expect(shown(root)).toEqual([
      lineWith(
        "shop is in refunded, which this page's diagram does not have; rebuild viz.json from the running code.",
      ),
    ]);
  });

  test("a later step with every state drawn clears the not-drawn line", () => {
    const { root, line } = setup({ at: AT });
    line.take(open);
    line.take(step("refunded"));
    line.take(step("inCart"));
    expect(shown(root)).toEqual([]);
  });

  test("a step of another machine does not change the not-drawn line", () => {
    const { root, line } = setup({ at: AT });
    line.take(open);
    line.take(step("refunded"));
    line.take(step("refunded", { machine: "other" }));
    expect(shown(root)).toEqual([
      lineWith(
        "shop is in refunded, which this page's diagram does not have; rebuild viz.json from the running code.",
      ),
    ]);
  });

  test("failed() shows that the machine could not be drawn, with the message", () => {
    const { root, line } = setup({ at: AT });
    line.take(open);
    line.showDrawFailure({ machine: "shop", message: "boom" });
    expect(shown(root)).toEqual([lineWith("This page could not draw shop: boom.")]);
  });

  test("failed() keeps the document: a later step is judged against it", () => {
    const { root, line } = setup({ at: AT });
    line.take(open);
    line.showDrawFailure({ machine: "shop", message: "boom" });
    line.take(step("refunded"));
    expect(shown(root)).toEqual([
      lineWith(
        "shop is in refunded, which this page's diagram does not have; rebuild viz.json from the running code.",
      ),
    ]);
  });

  test("the source is set as text, never as HTML", () => {
    const { root, line } = setup({ at: AT }, { source: "<b>src</b>" });
    line.place();
    expect(shown(root)).toEqual([lineWith("Waiting for <b>src</b> to send its machines.")]);
  });

  test("place() moves the line to be root's first child when it is not", () => {
    const { root, line } = setup({ at: AT });
    const other = document.createElement("span");
    other.textContent = "other";
    root.append(other);
    line.place();
    expect(shown(root)).toEqual([
      lineWith("Waiting for https://app.example.test/watch to send its machines."),
      { tag: "SPAN", cls: "", role: undefined, watch: false, text: "other", inside: 0 },
    ]);
  });

  test("place() puts the line back first after something replaced root's children", () => {
    const { root, line } = setup({ at: AT });
    line.place();
    const other = document.createElement("span");
    other.textContent = "other";
    root.textContent = "";
    root.append(other);
    line.place();
    expect(shown(root)).toEqual([
      lineWith("Waiting for https://app.example.test/watch to send its machines."),
      { tag: "SPAN", cls: "", role: undefined, watch: false, text: "other", inside: 0 },
    ]);
  });
});
