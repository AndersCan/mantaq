import type { AnyActor } from "@mantaq/core";
import type { VizActorRef, VizJson, VizLiveStep } from "../../schema.ts";
import { messageOf } from "../parts/message-of.ts";

/** Which part of a watched machine an actor is. */
export interface ObservedPart {
  /** "root": the machine's own actor; "region": a core region; "actor": another actor the factory returned beside `actor`; "child": an actor map child. */
  kind: "root" | "region" | "actor" | "child";
  /** Absent for the root; `{ region: <dotted path> }` for a region, `{ region: <name> }` for another actor, `{ map, key }` for a child. */
  ref?: VizActorRef;
}

/** Reads the root's context as an entry or a view carries it. */
export type ContextReader = (root: AnyActor<unknown>) => VizJson;

/** What one part reports. */
export interface PartHooks {
  /** A transition or an error of the part, as a step entry. */
  entry(entry: VizLiveStep): void;
  /** Core's `change` of the part. */
  changed(): void;
}

/** The part to watch and whom to tell. */
export interface WatchPartOptions {
  /** The machine's own actor: every entry carries its context. */
  root: AnyActor<unknown>;
  part: ObservedPart;
  hooks: PartHooks;
  /** Gives each entry's `context`. */
  context: ContextReader;
  /** true: an error the actor already holds when watched is reported like a new one (the live driver keeps this). Default false. */
  replayErrors?: boolean;
}

/** One step as `watchPart` reports it, before the part's prefix and actor are added. */
interface StepFields {
  from: string;
  event: string;
  to: string;
  outcome: "transition" | "stay";
  effects: string[];
  error?: string;
}

/**
 * Reports a part's transitions, errors and changes to `options`, through core's `on` hooks, and returns the function that stops it. A hook runs inside core's listener, so a caller gets each entry before `send` returns; an error or change already held when watched is not reported (an error only with `replayedErrors`).
 */
export function watchPart(actor: AnyActor<unknown>, options: WatchPartOptions): () => void {
  const { part, hooks, root } = options;
  const prefix = prefixOf(part);
  let isSubscribing = true;

  function report(fields: StepFields): void {
    hooks.entry({
      from: prefix + fields.from,
      event: fields.event,
      to: prefix + fields.to,
      outcome: fields.outcome,
      ...(part.ref === undefined ? {} : { actor: part.ref }),
      effects: fields.effects,
      context: options.context(root),
      error: errorOf(fields.error),
      sent: [],
    });
  }

  const unsubscribers = [
    actor.on("transition", {
      fn: (info) => {
        report({
          from: info.from,
          event: info.event.type,
          to: info.to,
          outcome: info.transitioned ? "transition" : "stay",
          effects: info.effects,
        });
      },
    }),
    actor.on("error", {
      fn: (info) => {
        if (isSubscribing && options.replayErrors !== true) return;
        report({
          from: info.state.name,
          event: info.event.type,
          to: actor.state.name,
          outcome: "stay",
          effects: [],
          error: messageOf(info.error),
        });
      },
    }),
    actor.on("change", {
      fn: () => {
        if (!isSubscribing) hooks.changed();
      },
    }),
  ];
  isSubscribing = false;

  return () => {
    for (const stop of unsubscribers) stop();
  };
}

/** "" for the root; `<name>.` for a region, another actor, or a child map. */
function prefixOf(part: ObservedPart): string {
  if (part.ref === undefined) return "";
  return "region" in part.ref ? `${part.ref.region}.` : `${part.ref.map}.`;
}

/** The step's error field: its message, or the schema's null when there is none. */
function errorOf(message: string | undefined): VizLiveStep["error"] {
  return message === undefined ? JSON.parse("null") : message;
}
