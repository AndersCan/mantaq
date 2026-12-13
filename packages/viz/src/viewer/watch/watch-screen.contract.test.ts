// @vitest-environment happy-dom
import type { VizActorState, VizLiveStep, VizMachine, VizWatchMessage } from "../../schema.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { watchScreen } from "./watch-screen.ts";

function machine(id: string): VizMachine {
  return {
    ...machineOf({
      states: [stateOf("open", { initial: true }), stateOf("reviewing")],
      edges: [edgeOf("open", { event: "REVIEW", to: "reviewing" })],
    }),
    id,
  };
}

function open(...ids: string[]): VizWatchMessage {
  return { kind: "open", viz: { schemaVersion: VIZ_SCHEMA_VERSION, machines: ids.map(machine) } };
}

function actorState(state: string): VizActorState {
  return { state, regions: {}, children: [], context: null, payload: null };
}

/** A machine's first step since the open: nothing listed before it, so `last` is null. */
function firstStep(id: string): VizWatchMessage {
  return { kind: "step", machine: id, last: null, after: [], state: actorState("open") };
}

/** A later step of a machine: open -REVIEW-> reviewing. */
function laterStep(id: string): VizWatchMessage {
  const last: VizLiveStep = {
    from: "open",
    event: "REVIEW",
    to: "reviewing",
    outcome: "transition",
    effects: [],
    sent: [],
    context: null,
    error: null,
  };
  return { kind: "step", machine: id, last, after: [], state: actorState("reviewing") };
}

function rootElement(): HTMLElement {
  const root = document.createElement("div");
  document.body.append(root);
  return root;
}

/** The message of the error `JSON.parse("{")` throws, read once so the expectation does not hard-code the engine's wording. */
function parseErrorMessage(): string {
  try {
    JSON.parse("{");
    return "no error";
  } catch (error: unknown) {
    return error instanceof Error ? error.message : String(error);
  }
}

const PARSE_MESSAGE = parseErrorMessage();

interface Broken {
  broken: boolean;
}

/** A root whose `ownerDocument` throws while `broken` is set: any mount into it throws. */
function brokenRoot(state: Broken): HTMLElement {
  const root = rootElement();
  Object.defineProperty(root, "ownerDocument", {
    get: () => (state.broken ? JSON.parse("{") : document),
  });
  return root;
}

interface Screen {
  send: (message: VizWatchMessage) => void;
  log: string[];
}

/** Each `mounted` and `failed` call, in order, as one string each. */
function screen(root: HTMLElement): Screen {
  const log: string[] = [];
  const send = watchScreen(root, {
    mounted: () => {
      log.push("mounted");
    },
    failed: (failure) => {
      log.push(`failed ${failure.machine}: ${failure.message}`);
    },
  });
  return { send, log };
}

describe("watchScreen contract", () => {
  test("a step before any open is ignored", () => {
    const { send, log } = screen(rootElement());
    send(firstStep("a"));
    expect(log).toEqual([]);
  });

  test("an open with one machine mounts that machine's viewer at once", () => {
    const { send, log } = screen(rootElement());
    send(open("a"));
    expect(log).toEqual(["mounted"]);
  });

  test("an open with no machine mounts at once", () => {
    const { send, log } = screen(rootElement());
    send(open());
    expect(log).toEqual(["mounted"]);
  });

  test("an open with several machines mounts the board at once", () => {
    const { send, log } = screen(rootElement());
    send(open("a", "b"));
    expect(log).toEqual(["mounted"]);
  });

  test("an open drops the drivers from before it", () => {
    const { send, log } = screen(rootElement());
    send(open("a"));
    send(firstStep("a"));
    send(open("a"));
    send(firstStep("a"));
    expect(log).toEqual(["mounted", "mounted", "mounted", "mounted"]);
  });

  test("the open's document is the one of the latest open", () => {
    const { send, log } = screen(rootElement());
    send(open("a"));
    send(open("b"));
    send(firstStep("a"));
    expect(log).toEqual(["mounted", "mounted"]);
  });

  test("a step for a machine id the open's document does not have is ignored", () => {
    const { send, log } = screen(rootElement());
    send(open("a"));
    send(firstStep("zz"));
    expect(log).toEqual(["mounted"]);
  });

  test("a step for __proto__ is ignored when the open's document has no __proto__ machine", () => {
    const { send, log } = screen(rootElement());
    send(open("a"));
    send(firstStep("__proto__"));
    expect(log).toEqual(["mounted"]);
  });

  test("a machine whose id is __proto__ takes its steps like any other id", () => {
    const { send, log } = screen(rootElement());
    send(open("__proto__"));
    send(firstStep("__proto__"));
    expect(log).toEqual(["mounted", "mounted"]);
  });

  test("a machine's first step since the open mounts its viewer again", () => {
    const { send, log } = screen(rootElement());
    send(open("a"));
    send(firstStep("a"));
    expect(log).toEqual(["mounted", "mounted"]);
  });

  test("a later step of a machine mounts nothing", () => {
    const { send, log } = screen(rootElement());
    send(open("a"));
    send(firstStep("a"));
    send(laterStep("a"));
    expect(log).toEqual(["mounted", "mounted"]);
  });

  test("a first step of a machine while the board shows mounts nothing", () => {
    const { send, log } = screen(rootElement());
    send(open("a", "b"));
    send(firstStep("a"));
    expect(log).toEqual(["mounted"]);
  });

  test("a mount that throws reports the machine and the error's message, then mounted follows", () => {
    const state: Broken = { broken: true };
    const { send, log } = screen(brokenRoot(state));
    send(open("a"));
    expect(log).toEqual([`failed a: ${PARSE_MESSAGE}`, "mounted"]);
  });

  test("a board mount that throws reports the open's machine ids joined with ', '", () => {
    const state: Broken = { broken: true };
    const { send, log } = screen(brokenRoot(state));
    send(open("a", "b"));
    expect(log).toEqual([`failed a, b: ${PARSE_MESSAGE}`, "mounted"]);
  });

  test("messages after a mount that threw are taken as if it had not thrown", () => {
    const state: Broken = { broken: true };
    const { send, log } = screen(brokenRoot(state));
    send(open("a"));
    state.broken = false;
    send(open("a"));
    expect(log).toEqual([`failed a: ${PARSE_MESSAGE}`, "mounted", "mounted"]);
  });

  test("a machine whose first mount threw mounts again on its next message", () => {
    const state: Broken = { broken: true };
    const { send, log } = screen(brokenRoot(state));
    send(open("a"));
    send(firstStep("a"));
    expect(log).toEqual([
      `failed a: ${PARSE_MESSAGE}`,
      "mounted",
      `failed a: ${PARSE_MESSAGE}`,
      "mounted",
    ]);
  });
});
