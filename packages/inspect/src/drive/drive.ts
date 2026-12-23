import type {
  ObservedPart,
  VizActorRef,
  VizDriver,
  VizLiveState,
  VizLiveStep,
  VizMessage,
  VizStep,
} from "@mantaq/viz";
import type { ActorMapLike } from "@mantaq/viz/internal";
import { contextJson, isActor, jsonOf, regionActors } from "@mantaq/viz/internal";
import { applyStep, contextText, eventCatalog, targetOf } from "../fuzz/run.ts";
import type { AnyActor, VirtualClock } from "@mantaq/core";
import { Either } from "@mantaq/utils";
import type { FuzzTarget } from "../fuzz/run.ts";
import { watchDeliveries } from "../fuzz/deliveries.ts";
import { watchSession } from "./session/session.ts";
import type { WatchedSession } from "./session/session.ts";

/** Each timer callback starts a new top-level dispatch; report it so follow-ups are only matched within one dispatch. */
function markTimerStarts(clock: VirtualClock, onStart: () => void): void {
  const setTimer = clock.setTimeout.bind(clock);
  const setRepeat = clock.setInterval.bind(clock);
  const wrap = (cb: () => void) => () => {
    onStart();
    cb();
  };
  clock.setTimeout = (ms, options) => setTimer(ms, { ...options, cb: wrap(options.cb) });
  clock.setInterval = (ms, options) => setRepeat(ms, { ...options, cb: wrap(options.cb) });
}

interface HeldEffect {
  name: string;
  signal: AbortSignal;
}

function isEffectEntry(value: unknown): value is { name: string; fn: unknown } {
  return (
    typeof value === "object" &&
    value !== null &&
    "name" in value &&
    typeof value.name === "string" &&
    "fn" in value &&
    typeof value.fn === "function"
  );
}

function hasSignal(value: unknown): value is { signal: AbortSignal } {
  return (
    typeof value === "object" &&
    value !== null &&
    "signal" in value &&
    value.signal instanceof AbortSignal
  );
}

/** Swap each effect body for a stub that only records its signal; recurse into regions. */
export function holdEffects(actor: AnyActor<unknown>, held: HeldEffect[]): void {
  for (const list of Object.values(actor.options?.effects ?? {})) {
    for (const [index, entry] of list.entries()) {
      if (!isEffectEntry(entry)) continue;
      list[index] = {
        ...entry,
        fn: (input: unknown) => {
          if (hasSignal(input)) held.push({ name: entry.name, signal: input.signal });
        },
      };
    }
  }
  for (const region of Object.values(actor.regions)) holdEffects(region, held);
}

export interface DriverOptions {
  /** `held` (default): effect bodies do not run and the Step tab names each waiting effect and the arrows that answer it; first-state effects still run, because core runs them while the actor is built. `real`: they run. */
  effectMode?: "held" | "real";
}

/** Core reports a transition after its effects ran, so a follow-up a sync effect sent is recorded before the transition that started it: put the starter first. */
function startedFollowUp(
  entry: VizLiveStep,
  recorded: { log: VizLiveStep[]; flags: { inside: boolean; segment: number } },
): boolean {
  const { log, flags } = recorded;
  return flags.inside && entry.effects.length > 0 && entry.to === log[flags.segment]?.from;
}

/** A part of the running machine, as the watch names it in its step entries. */
type Part = ObservedPart;

/** What a part's state names start with in its step entries: nothing for the machine itself. */
function prefixOf(part: Part): string {
  return part.ref === undefined ? "" : `${nameOf(part.ref)}.`;
}

/** The part that last moved in this step or is sending now; "" is the machine, null no part. A wire on a part's `transition` listener registered in `create` runs before the driver's, so its sends stay null. */
interface Hearing {
  mover: string | null;
}

/** The name a message carries for a part: "" for the machine itself. */
function nameOf(ref: VizActorRef | undefined): string {
  if (ref === undefined) return "";
  return "region" in ref ? ref.region : ref.map;
}

/** A part that moved is the sender of what app code sends next. */
function noteMover(hearing: Hearing, entry: VizLiveStep): void {
  if (entry.outcome === "transition" || entry.outcome === "stay")
    hearing.mover = nameOf(entry.actor);
}

/** A message a part was sent. */
interface Mail {
  event: string;
  message: VizMessage;
}

interface TakenMail extends Mail {
  ref: VizActorRef | undefined;
}

/** The messages a session's parts were sent and have not reported yet. */
interface MailRoom {
  /** Their handler runs now: the next entry of the part for the event is theirs. */
  taking: TakenMail[];
  /** Per part, drops the messages it never looked at. */
  flushes: Array<() => void>;
}

/** Put a message on the entry of the handler that took it. */
function stampMessage(mail: MailRoom, entry: VizLiveStep): void {
  const index = mail.taking.findIndex(
    (each) => each.event === entry.event && sameActor(each.ref, entry.actor),
  );
  const [taken] = index === -1 ? [] : mail.taking.splice(index, 1);
  if (taken !== undefined) entry.message = taken.message;
}

/**
 * Wrap a part's `send` so each message another part sends it is recorded: taken
 * when a handler ran, else dropped with an `ignored` entry. A message sent during
 * the part's own step is judged when the part gets to it. The step's own send is skipped.
 */
function wrapSend(
  actor: AnyActor<unknown>,
  part: Part,
  at: {
    root: AnyActor<unknown>;
    flags: Session["flags"];
    hearing: Hearing;
    mail: MailRoom;
    record: (e: VizLiveStep) => void;
  },
): void {
  const { root, flags, hearing, mail, record } = at;
  const send = actor.send.bind(actor);
  const drop = ({ event, message }: Mail): void => {
    const state = `${prefixOf(part)}${actor.state.name}`;
    record({
      from: state,
      event,
      to: state,
      outcome: "ignored",
      ...(part.ref === undefined ? {} : { actor: part.ref }),
      effects: [],
      context: contextJson(root) ?? null,
      error: null,
      sent: [],
      message: { ...message, dropped: "noHandler" },
    });
  };
  const deliveries = watchDeliveries<Mail>(actor, {
    taken: (each) => {
      mail.taking.push({ ...each, ref: part.ref });
      hearing.mover = nameOf(part.ref);
    },
    dropped: drop,
  });
  const flush = (): void => {
    deliveries.flush();
    const unreported = mail.taking.filter((each) => sameActor(each.ref, part.ref));
    mail.taking = mail.taking.filter((each) => !unreported.includes(each));
    for (const each of unreported) drop(each);
  };
  mail.flushes.push(flush);
  actor.send = (event) => {
    const type = event.type;
    if (flags.own?.actor === actor && flags.own.event === type) {
      flags.own = null;
      send(event);
      return;
    }
    const before = hearing.mover;
    const sender = before === nameOf(part.ref) ? null : before;
    const payload = "payload" in event ? jsonOf(event.payload) : undefined;
    const message: VizMessage = {
      sender,
      dropped: null,
      ...(payload === undefined ? {} : { payload }),
    };
    hearing.mover = nameOf(part.ref);
    try {
      deliveries.send({ event: type, message }, () => {
        send(event);
      });
    } finally {
      hearing.mover = before;
    }
    if (flags.inside) return;
    // No step ends here: what still waits after the running code is never handled.
    queueMicrotask(() => {
      if (!flags.disposed) flush();
    });
  };
}

/** The log entry for an event nobody handled: ignored, or missing when its actor does not exist. */
function unhandled(
  step: Extract<VizStep, { kind: "event" }>,
  at: { actor: AnyActor<unknown>; target: AnyActor<unknown> | undefined; root: string },
): VizLiveStep {
  const ref = step.actor;
  const gone = ref !== undefined && at.target === undefined;
  const scope = nameOf(ref);
  const here = ref === undefined ? at.root : `${scope}.${at.target?.state.name ?? ""}`;
  const state = gone ? "" : here;
  return {
    from: state,
    event: step.event,
    to: state,
    outcome: gone ? "missing" : "ignored",
    ...(ref === undefined ? {} : { actor: ref }),
    effects: [],
    context: contextJson(at.actor) ?? null,
    error: null,
    sent: [],
  };
}

function sameActor(left: VizActorRef | undefined, right: VizActorRef | undefined): boolean {
  if (left === undefined || right === undefined) return left === right;
  if ("region" in left || "region" in right) {
    return "region" in left && "region" in right && left.region === right.region;
  }
  return left.map === right.map && left.key === right.key;
}

function newFlags(quiet: boolean): Stepping["flags"] & { disposed: boolean } {
  return { inside: true, disposed: quiet, segment: 0, pending: 0, own: null };
}

interface Stepping {
  actor: AnyActor<unknown>;
  clock: VirtualClock;
  internal: Set<string>;
  log: VizLiveStep[];
  steps: VizStep[];
  flags: {
    inside: boolean;
    segment: number;
    pending: number;
    own: { actor: AnyActor<unknown>; event: string } | null;
  };
  /** The part that last moved, for naming a message's sender. */
  hearing: Hearing;
  mail: MailRoom;
  maps: Record<string, ActorMapLike>;
  actors: Record<string, AnyActor<unknown>>;
}

/** Apply one step to a session and return the log entry it produced. */
function stepOn(at: Stepping, step: VizStep): VizLiveStep | undefined {
  const { actor, clock, internal, log, steps, flags, maps, actors, hearing, mail } = at;
  log.length = 0;
  hearing.mover = null;
  flags.segment = 0;
  flags.inside = true;
  flags.pending = 1;
  const before = actor.state.name;
  const target = step.kind === "event" ? targetOf(actor, step.actor, maps, actors) : undefined;
  if (target !== undefined && step.kind === "event") {
    flags.own = { actor: target, event: step.event };
  }
  try {
    applyStep(actor, { step, clock, internal, maps, actors });
  } finally {
    for (const flush of mail.flushes) flush();
    flags.inside = false;
    flags.pending = 0;
    hearing.mover = null;
  }
  steps.push(step);
  if (step.kind !== "event") return undefined;
  const own = log.findIndex(
    (entry) =>
      entry.message === undefined &&
      entry.event === step.event &&
      sameActor(entry.actor, step.actor),
  );
  const [entry] = own === -1 ? [] : log.splice(own, 1);
  if (entry !== undefined) log.unshift(entry);
  else log.unshift(unhandled(step, { actor, target, root: before }));
  return log[0];
}

interface PlaceOptions {
  /** With what each part holds: its state payload and context. */
  contents: boolean;
}

/** Where a part and the regions below it are, by path. Reads only, so it is safe on the live actor. */
function placesOf(part: AnyActor<unknown>, options: PlaceOptions): unknown[] {
  const all = [{ path: "", actor: part }, ...regionActors(part)];
  return all.map(({ path, actor }) => {
    if (!options.contents) return [path, actor.state.name];
    return [path, actor.state.name, jsonOf(actor.snapshot().payload) ?? null, contextText(actor)];
  });
}

/**
 * Where every part of the session is, as one comparable string: the machine, its regions, the
 * returned machines and each map child. What the parts hold counts only where effects run: a timer
 * may then have changed it on the live actor alone. With effects held it can differ only by a random
 * id or a time a handler made, which says nothing about the arrow.
 */
function whereText(at: Stepping, effectMode: "held" | "real"): string {
  const options = { contents: effectMode === "real" };
  const children = Object.entries(at.maps).flatMap(([name, map]) =>
    map
      .keys()
      .toSorted()
      .map((key) => {
        const child = map.get(key);
        return [name, key, isActor(child) ? placesOf(child, options) : []];
      }),
  );
  const others = Object.entries(at.actors).map(([name, part]) => [name, placesOf(part, options)]);
  return JSON.stringify([contextText(at.actor), placesOf(at.actor, options), others, children]);
}

function retire(copy: Session): void {
  disposeParts(copy);
  copy.actor.dispose();
}

/** Each state a quiet copy is in at the start and after `steps`; stops after a step that throws. Disposes the copy. */
function walkCopy(copy: Session, steps: ReadonlyArray<VizStep>): VizLiveState[] {
  const out = [liveView(copy, "held")];
  Either.from(() => {
    for (const step of steps) {
      stepOn(copy, step);
      out.push(liveView(copy, "held"));
    }
  });
  retire(copy);
  return out;
}

/** What a running session looks like now: the watch's view (it sweeps gone children first), after spent held effects are dropped. */
function liveView(session: Session, effectMode: "held" | "real"): VizLiveState {
  const { clock, steps, log, held, watched } = session;
  const where = watched.view();
  const waiting = held.filter((each) => !each.signal.aborted);
  held.splice(0, held.length, ...waiting);
  return {
    state: where.state,
    regions: where.regions,
    children: where.children,
    removed: where.removed,
    steps: [...steps],
    last: log[0] ?? null,
    after: log.slice(1),
    timers: clock.pendingTimers().map((timer) => ({
      id: String(timer.id),
      ms: timer.ms,
      deadline: timer.deadline,
      eventName: timer.eventName ?? null,
    })),
    context: where.context,
    payload: where.payload,
    effectMode,
    waiting: waiting.map((each) => each.name),
  };
}

/** Dispose the maps and the other machines a session started; the root actor is the caller's. */
function disposeParts(at: Stepping): void {
  for (const map of Object.values(at.maps)) map.dispose();
  for (const part of Object.values(at.actors)) part.dispose();
}

interface Session extends Stepping {
  flags: Stepping["flags"] & { disposed: boolean };
  held: HeldEffect[];
  watched: WatchedSession;
}

/**
 * A running actor for the viewer. Steps go through the same function the
 * fuzzer replays with, so live and fuzzed behaviour cannot drift. No node APIs.
 */
export function createDriver(target: FuzzTarget, options: DriverOptions = {}): VizDriver {
  const effectMode = options.effectMode ?? "held";
  let session = start(target);
  let onChange: ((state: VizLiveState) => void) | null = null;

  function start(from: FuzzTarget, quiet = false) {
    const { actor, clock, made } = from.create();
    const internal = new Set(eventCatalog(actor).internal);
    const log: VizLiveStep[] = [];
    const steps: VizStep[] = [];
    const flags = newFlags(quiet);
    const hearing: Hearing = { mover: null };
    const mail: MailRoom = { taking: [], flushes: [] };
    const held: HeldEffect[] = [];
    const holding = quiet || effectMode === "held";
    if (holding) holdEffects(actor, held);

    markTimerStarts(clock, () => {
      flags.segment = log.length;
    });

    function record(entry: VizLiveStep): void {
      if (entry.message === undefined) stampMessage(mail, entry);
      noteMover(hearing, entry);
      if (startedFollowUp(entry, { log, flags })) log.splice(flags.segment, 0, entry);
      else log.push(entry);
      changed();
    }

    function changed(): void {
      if (!flags.inside && !flags.disposed) onChange?.(view());
    }

    function joined(receiver: AnyActor<unknown>, part: Part): void {
      if (holding && part.kind !== "root") holdEffects(receiver, held);
      wrapSend(receiver, part, { root: actor, flags, hearing, mail, record });
    }

    function count(): number {
      return steps.length + flags.pending;
    }

    const watched = watchSession(made, { root: actor, record, joined, changed, count, log });
    flags.inside = false;
    return {
      actor,
      clock,
      internal,
      log,
      steps,
      flags,
      hearing,
      mail,
      held,
      maps: watched.maps,
      actors: watched.actors,
      watched,
    };
  }

  function view(): VizLiveState {
    return liveView(session, effectMode);
  }

  /** Replay the walk on a fresh quiet copy, then apply the candidate. Null when the copy drifted or threw. */
  function tryOnCopy(candidate: VizStep): VizLiveStep | null {
    const live = session;
    const copy = start(target, true);
    const result = Either.from(() => {
      for (const done of live.steps) stepOn(copy, done);
      const same = whereText(copy, effectMode) === whereText(live, effectMode);
      return same ? (stepOn(copy, candidate) ?? null) : null;
    });
    retire(copy);
    return Either.isRight(result) ? result[1] : null;
  }

  return {
    listen(callback) {
      onChange = callback;
    },
    reset() {
      session.flags.disposed = true;
      retire(session);
      session = start(target);
      return view();
    },
    step(step) {
      stepOn(session, step);
      return view();
    },
    dryRun(candidates) {
      return candidates.map((candidate) => tryOnCopy(candidate));
    },
    dryWalk: (steps) => walkCopy(start(target, true), steps),
  };
}
