import { Either } from "@mantaq/utils";
import type { AnyActor, VirtualClock } from "@mantaq/core";
import type { VizJson, VizStep } from "@mantaq/viz";
import { holdEffects } from "../drive/drive.ts";
import { applyStep, eventCatalog, targetOf } from "../fuzz/run.ts";
import type { FuzzTarget } from "../fuzz/run.ts";
import { actorMapsOf, otherActorsOf } from "@mantaq/watch/internal";
import type { ActorMapLike } from "@mantaq/watch/internal";

/** An event the root took: its type and payload. */
interface EventLike {
  type: string;
  payload?: unknown;
}

interface Parts {
  maps: Readonly<Record<string, ActorMapLike>>;
  actors: Readonly<Record<string, AnyActor<unknown>>>;
}

function dropOne(list: string[], item: string): boolean {
  const at = list.indexOf(item);
  if (at < 0) return false;
  list.splice(at, 1);
  return true;
}

/** Why a step cannot be replayed (unknown region or event), or null. */
function stepProblem(root: AnyActor<unknown>, step: VizStep, parts: Parts): string | null {
  const { maps, actors } = parts;
  if (step.kind !== "event") return null;
  const ref = step.actor;
  if (ref !== undefined && "map" in ref && maps[ref.map] === undefined) {
    return `unknown actor map "${ref.map}"`;
  }
  // A map child may not exist yet while the steps are only being checked.
  if (ref !== undefined && "map" in ref) return null;
  const target = targetOf(root, ref, maps, actors);
  if (target === undefined) return `unknown region "${ref?.region}"`;
  const catalog = eventCatalog(target);
  if (catalog.inputs.includes(step.event) || catalog.internal.includes(step.event)) return null;
  return ref === undefined
    ? `unknown event "${step.event}"`
    : `unknown event "${step.event}" in region ${ref.region}`;
}

function release(actor: AnyActor<unknown>, parts: Parts): void {
  for (const map of Object.values(parts.maps)) map.dispose();
  for (const part of Object.values(parts.actors)) part.dispose();
  actor.dispose();
}

/** Every event type the root handles, and `<name>\0<type>` for each other machine, as it happens. */
function producedBy(
  actor: AnyActor<unknown>,
  actors: Readonly<Record<string, AnyActor<unknown>>>,
): string[] {
  const produced: string[] = [];
  actor.on("transition", { fn: ({ event }) => void produced.push(event.type) });
  for (const [name, part] of Object.entries(actors)) {
    part.on("transition", { fn: ({ event }) => void produced.push(`${name}\u0000${event.type}`) });
  }
  return produced;
}

/** The `produced` key of a step on another machine the factory returned, or "" (never produced). */
function partKey(step: VizStep): string {
  if (step.kind !== "event" || step.actor === undefined || !("region" in step.actor)) return "";
  return `${step.actor.region}\u0000${step.event}`;
}

function firstProblem(
  actor: AnyActor<unknown>,
  steps: ReadonlyArray<VizStep>,
  parts: Parts,
): string | null {
  for (const step of steps) {
    const problem = stepProblem(actor, step, parts);
    if (problem !== null) return problem;
  }
  return null;
}

interface Play {
  actor: AnyActor<unknown>;
  clock: VirtualClock;
  parts: Parts;
}

function keptSteps(steps: ReadonlyArray<VizStep>, play: Play): VizStep[] {
  const { actor, clock, parts } = play;
  const { maps, actors } = parts;
  const internal = new Set(eventCatalog(actor).internal);
  const produced = producedBy(actor, actors);
  const kept: VizStep[] = [];
  for (const step of steps) {
    const root = step.kind === "event" && step.actor === undefined;
    if (root && internal.has(step.event) && dropOne(produced, step.event)) continue;
    const part = partKey(step);
    if (dropOne(produced, part)) continue;
    produced.length = 0;
    applyStep(actor, { step, clock, internal, maps, actors });
    if (root && internal.has(step.event)) dropOne(produced, step.event);
    dropOne(produced, part);
    kept.push(step);
  }
  return kept;
}

/** What `replaySteps` replays and how the effects run. */
interface ReplayRun {
  steps: ReadonlyArray<VizStep>;
  /** `held`: effect bodies do not run, as on the page by default, so an event only a running effect sends is kept. */
  effectMode: "held" | "real";
}

function begin(target: FuzzTarget, steps: ReadonlyArray<VizStep>): Either<string, Play> {
  const { actor, clock, made } = target.create();
  const parts = { maps: actorMapsOf(made).maps, actors: otherActorsOf(made, actor) };
  const problem = firstProblem(actor, steps, parts);
  if (problem === null) return Either.right({ actor, clock, parts });
  release(actor, parts);
  return Either.left(problem);
}

/**
 * Replay a recording on a fresh actor and keep only the steps it cannot
 * reproduce: an internal event the replay already produced is dropped.
 * Left with the reason when a step cannot be replayed.
 */
export function replaySteps(
  target: FuzzTarget,
  run: ReplayRun,
): Either<string, { steps: VizStep[]; end: string }> {
  const begun = begin(target, run.steps);
  if (Either.isLeft(begun)) return begun;
  const play = begun[1];
  if (run.effectMode === "held") {
    for (const each of [play.actor, ...Object.values(play.parts.actors)]) holdEffects(each, []);
  }
  const steps = keptSteps(run.steps, play);
  const end = play.actor.state.name;
  release(play.actor, play.parts);
  return Either.right({ steps, end });
}

/** The payload as JSON data, or Left when JSON.stringify rejects it or changes a value (a Date's toJSON, a Set, NaN). */
function plainJson(payload: unknown): Either<string, VizJson> {
  let rewritten = payload === undefined;
  const text = Either.from(() =>
    JSON.stringify(payload, function (this: object, key: string, value: unknown) {
      const dropped = value === undefined && !Array.isArray(this);
      const changed = !Object.is(value, Reflect.get(this, key)) || !keepsJson(value);
      if (changed && !dropped) rewritten = true;
      return value;
    }),
  );
  return Either.isLeft(text) || rewritten
    ? Either.left("payload is not JSON")
    : Either.right(JSON.parse(text[1]));
}

/** False for a value JSON changes or drops: NaN, Infinity, -0, a function, a Set, a Map, or an undefined array element (JSON writes null). */
function keepsJson(value: unknown): boolean {
  if (typeof value === "number") return Number.isFinite(value) && !Object.is(value, -0);
  if (typeof value === "object" && value !== null) {
    return Array.isArray(value) || Object.prototype.toString.call(value) === "[object Object]";
  }
  return value === null || typeof value === "string" || typeof value === "boolean";
}

/** An internal event a machine took while one step played: `region` names the other machine, absent for the root. */
interface TakenLike extends EventLike {
  region?: string;
}

/** The internal events taken while one step played, other than the one the step is. */
function foundAfter(step: VizStep, taken: ReadonlyArray<TakenLike>): TakenLike[] {
  if (step.kind !== "event") return [...taken];
  const ref = step.actor;
  if (ref !== undefined && !("region" in ref)) return [...taken];
  const region = ref?.region;
  const at = taken.findIndex((each) => each.type === step.event && each.region === region);
  return taken.filter((_, index) => index !== at);
}

/** The steps `recordedSteps` plays. */
interface RecordedRun {
  steps: ReadonlyArray<VizStep>;
}

/**
 * `steps` played with effects running, with each internal event the root took
 * on its own (a timer's) written in after the step that caused it, as a test
 * recording notes it. Left when a step cannot be replayed or a payload is not JSON.
 */
export function recordedSteps(
  target: FuzzTarget,
  run: RecordedRun,
): Either<string, { steps: VizStep[]; end: string }> {
  const { steps } = run;
  const begun = begin(target, steps);
  if (Either.isLeft(begun)) return begun;
  const { actor, clock, parts } = begun[1];
  const internal = new Set(eventCatalog(actor).internal);
  let taken: TakenLike[] = [];
  actor.on("transition", {
    fn: ({ event }) => void (internal.has(event.type) && taken.push(event)),
  });
  for (const [region, part] of Object.entries(parts.actors)) {
    const partInternal = new Set(eventCatalog(part).internal);
    part.on("transition", {
      fn: ({ event }) =>
        void (
          partInternal.has(event.type) &&
          taken.push({ type: event.type, payload: event.payload, region })
        ),
    });
  }
  const recorded: VizStep[] = [];
  let failure: string | undefined;
  for (const step of steps) {
    taken = [];
    applyStep(actor, { step, clock, internal, maps: parts.maps, actors: parts.actors });
    recorded.push(step);
    for (const each of foundAfter(step, taken)) {
      const payload = plainJson(each.payload);
      const actorRef = each.region === undefined ? {} : { actor: { region: each.region } };
      if (Either.isLeft(payload)) failure = payload[0];
      else recorded.push({ kind: "event", event: each.type, payload: payload[1], ...actorRef });
    }
  }
  const end = actor.state.name;
  release(actor, parts);
  return failure === undefined ? Either.right({ steps: recorded, end }) : Either.left(failure);
}
