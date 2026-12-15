import { isNever } from "../../is-never.ts";
import type { VizActorState, VizDocument, VizMachine, VizWatchMessage } from "../../schema.ts";
import type { WatchNotice } from "../watch/mount-watch.ts";
import { drawFailedText } from "../watch-texts/texts.ts";

/**
 * What the status line of a watch is about: one thing at a time, the newest news wins. `quiet`: there is no news,
 * and no line shows. Every status stays until an input replaces it (`reconnected` and `unreadable` included).
 */
export type WatchStatus =
  | { kind: "waiting" }
  | { kind: "quiet" }
  | { kind: "lost"; at: Date }
  | { kind: "unreachable" }
  | { kind: "reconnected"; at: Date }
  | { kind: "unreadable" }
  | { kind: "notDrawn"; machine: string; state: string }
  | { kind: "drawFailed"; machine: string; message: string };

/** The status, with what the next input is judged by. */
export interface StatusMemory {
  status: WatchStatus;
  /** The document of the latest open; undefined before the first. */
  viz: VizDocument | undefined;
}

export interface NextStatusOptions {
  input: VizWatchMessage | WatchNotice;
  /** The clock: the time the input came. */
  now: () => Date;
}

/**
 * The status and document after one input of a watch. The clock is read only where the status takes a time, and
 * `before` is never changed. An input the document cannot judge leaves the status as it was.
 */
export function nextMemory(before: StatusMemory, options: NextStatusOptions): StatusMemory {
  const input = options.input;
  switch (input.kind) {
    case "open":
      if (before.viz === undefined) {
        return { status: { kind: "quiet" }, viz: input.viz };
      }
      return { status: { kind: "reconnected", at: options.now() }, viz: input.viz };
    case "lost":
      return nextStatusAfterLoss(before, { input, now: options.now });
    case "unreadable":
      return { status: { kind: "unreadable" }, viz: before.viz };
    case "step":
      return nextStatusAfterStep(before, input);
    default:
      return isNever(input);
  }
}

interface NextStatusAfterLossOptions {
  input: Extract<WatchNotice, { kind: "lost" }>;
  now: () => Date;
}

function nextStatusAfterLoss(
  before: StatusMemory,
  options: NextStatusAfterLossOptions,
): StatusMemory {
  if (!options.input.retrying) {
    return { status: { kind: "unreachable" }, viz: before.viz };
  }
  if (before.viz === undefined || before.status.kind === "lost") {
    return { status: before.status, viz: before.viz };
  }
  return { status: { kind: "lost", at: options.now() }, viz: before.viz };
}

function nextStatusAfterStep(
  before: StatusMemory,
  input: Extract<VizWatchMessage, { kind: "step" }>,
): StatusMemory {
  const unchanged: StatusMemory = { status: before.status, viz: before.viz };
  if (before.viz === undefined) {
    return unchanged;
  }
  const machine = findMachine(before.viz, { machineId: input.machine });
  if (machine === undefined) {
    return unchanged;
  }
  const undrawnState = firstUndrawnState(machine, input.state);
  if (undrawnState !== undefined) {
    return {
      status: { kind: "notDrawn", machine: input.machine, state: undrawnState },
      viz: before.viz,
    };
  }
  const wasNotDrawnHere =
    before.status.kind === "notDrawn" && before.status.machine === input.machine;
  if (wasNotDrawnHere) {
    return { status: { kind: "quiet" }, viz: before.viz };
  }
  return unchanged;
}

interface FindMachineOptions {
  machineId: string;
}

function findMachine(viz: VizDocument, options: FindMachineOptions): VizMachine | undefined {
  for (const machine of viz.machines) {
    if (machine.id === options.machineId) {
      return machine;
    }
  }
  return undefined;
}

interface HasStateOptions {
  stateId: string;
}

function hasState(machine: VizMachine, options: HasStateOptions): boolean {
  for (const state of machine.states) {
    if (state.id === options.stateId) {
      return true;
    }
  }
  return false;
}

/** The first state id the step names, in the order the rule gives, that the machine does not have. */
function firstUndrawnState(machine: VizMachine, step: VizActorState): string | undefined {
  const regionStates = Object.values(step.regions);
  const childStates = step.children.map((child) => child.state);
  const ids = [step.state, ...regionStates, ...childStates];
  for (const id of ids) {
    // Core's own error state is in no diagram; the step's error says what happened.
    const isCoreError = id === "__error" || id.endsWith(".__error");
    if (!isCoreError && !hasState(machine, { stateId: id })) {
      return id;
    }
  }
  return undefined;
}

export interface StatusTextOptions {
  /** Where the messages come from, as the page names it (`WatchConnection.source`). */
  source: string;
}

/** The status line's text for a status, or undefined when no line shows. Values go in as they are, unescaped. */
export function statusText(status: WatchStatus, options: StatusTextOptions): string | undefined {
  const source = options.source;
  switch (status.kind) {
    case "waiting":
      return `Waiting for ${source} to send its machines.`;
    case "quiet":
      return undefined;
    case "lost": {
      const time = clockText(status.at);
      return `Lost ${source} at ${time}; the browser keeps retrying. Nothing after ${time} is shown.`;
    }
    case "unreachable":
      return `Could not connect to ${source}. Reload to try again.`;
    case "reconnected":
      return `Reconnected at ${clockText(status.at)}; steps from before are not listed.`;
    case "unreadable":
      return `${source} sent a message this page cannot read; the page and the app may use different mantaq versions.`;
    case "notDrawn":
      return `${status.machine} is in ${status.state}, which this page's diagram does not have; rebuild viz.json from the running code.`;
    case "drawFailed":
      return drawFailedText({ machine: status.machine, message: status.message });
    default:
      return isNever(status);
  }
}

/** Local time as hh:mm:ss, two digits each, hours 00-23. */
function clockText(time: Date): string {
  const hours = String(time.getHours()).padStart(2, "0");
  const minutes = String(time.getMinutes()).padStart(2, "0");
  const seconds = String(time.getSeconds()).padStart(2, "0");
  return `${hours}:${minutes}:${seconds}`;
}
