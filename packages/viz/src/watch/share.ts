import type { VizActorRef, VizActorState, VizJson, VizLiveStep } from "../schema.ts";

/** Where a value `share` is asked about comes from. */
export interface ShareOrigin {
  /** The machine's key in `watch`'s `machines`: its `VizMachine.id`. */
  machine: string;
  /** The part whose handler threw, for an error. Absent means the machine itself: always for context and payload, which are the machine's own. */
  actor?: VizActorRef;
  field: "context" | "payload" | "error";
}

/** Decides what of a value leaves the process: its JSON, or null to send nothing. `value` is the JSON copy the watch made. */
export type Share = (value: unknown, origin: ShareOrigin) => VizJson;

/** The machine a value belongs to, and the app's `share`; without one nothing is shared. */
export interface ShareOptions {
  machine: string;
  share?: Share;
}

/** What an entry's error becomes when the app does not share error text. */
export const ERROR_NOT_SHARED = "The app does not share error text.";

interface ShareRequest {
  share: Share;
  value: unknown;
  origin: ShareOrigin;
}

function nullJson(): VizJson {
  return JSON.parse("null");
}

function nullError(): VizLiveStep["error"] {
  return JSON.parse("null");
}

/** Runs `share` on one field; a throw counts as null, and the answer goes through `vizJson`. */
function askShare(request: ShareRequest): VizJson {
  try {
    return vizJson(request.share(request.value, request.origin));
  } catch {
    return nullJson();
  }
}

/**
 * A value as JSON, so an app that shares everything writes `share: (value) => vizJson(value)` with no cast.
 * Returns null for undefined, functions, symbols and values `JSON.stringify` cannot write, such as cycles or BigInts.
 */
export function vizJson(value: unknown): VizJson {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return nullJson();
  }
}

/**
 * A step entry with only what `share` gives leaving the process: the error text and the context are shared, and no
 * event payload is ever sent. The entry is not changed.
 */
export function sharedEntry(entry: VizLiveStep, options: ShareOptions): VizLiveStep {
  const context =
    options.share === undefined
      ? nullJson()
      : askShare({
          share: options.share,
          value: entry.context,
          origin: { machine: options.machine, field: "context" },
        });
  const error = sharedError(entry, options);
  const isMachine = entry.actor === undefined;
  if (isMachine) {
    return {
      from: entry.from,
      event: entry.event,
      to: entry.to,
      outcome: entry.outcome,
      effects: [...entry.effects],
      context,
      error,
      sent: [...entry.sent],
    };
  }
  return {
    from: entry.from,
    event: entry.event,
    to: entry.to,
    outcome: entry.outcome,
    actor: entry.actor,
    effects: [...entry.effects],
    context,
    error,
    sent: [...entry.sent],
  };
}

function sharedError(entry: VizLiveStep, options: ShareOptions): VizLiveStep["error"] {
  if (typeof entry.error !== "string") {
    return nullError();
  }
  if (options.share === undefined) {
    return ERROR_NOT_SHARED;
  }
  const origin: ShareOrigin =
    entry.actor === undefined
      ? { machine: options.machine, field: "error" }
      : { machine: options.machine, actor: entry.actor, field: "error" };
  const answer = askShare({ share: options.share, value: entry.error, origin });
  return typeof answer === "string" ? answer : ERROR_NOT_SHARED;
}

/**
 * Where a machine is, with only what `share` gives for its context and payload. The state is not changed.
 */
export function sharedState(state: VizActorState, options: ShareOptions): VizActorState {
  const context =
    options.share === undefined
      ? nullJson()
      : askShare({
          share: options.share,
          value: state.context,
          origin: { machine: options.machine, field: "context" },
        });
  const payload =
    options.share === undefined
      ? nullJson()
      : askShare({
          share: options.share,
          value: state.payload,
          origin: { machine: options.machine, field: "payload" },
        });
  return {
    state: state.state,
    regions: { ...state.regions },
    children: state.children.map((child) => ({
      map: child.map,
      key: child.key,
      state: child.state,
    })),
    context,
    payload,
  };
}
