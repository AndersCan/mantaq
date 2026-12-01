import { Either } from "@mantaq/utils";
import type { AnyActor, VirtualClock } from "@mantaq/core";
import type { VizStep } from "@mantaq/viz";
import { holdEffects } from "./drive.ts";
import { applyStep, eventCatalog, otherActorsOf, targetOf } from "./fuzz/run.ts";
import type { FuzzTarget } from "./fuzz/run.ts";
import { actorMapsOf } from "./maps.ts";
import type { ActorMapLike } from "./maps.ts";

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

/**
 * Replay a recording on a fresh actor and keep only the steps it cannot
 * reproduce: an internal event the replay already produced is dropped.
 * Left with the reason when a step cannot be replayed.
 */
export function replaySteps(
  target: FuzzTarget,
  run: ReplayRun,
): Either<string, { steps: VizStep[]; end: string }> {
  const { actor, clock, made } = target.create();
  const actors = otherActorsOf(made, actor);
  const parts = { maps: actorMapsOf(made).maps, actors };
  const problem = firstProblem(actor, run.steps, parts);
  if (problem !== null) {
    release(actor, parts);
    return Either.left(problem);
  }
  if (run.effectMode === "held") {
    for (const each of [actor, ...Object.values(actors)]) holdEffects(each, []);
  }
  const steps = keptSteps(run.steps, { actor, clock, parts });
  const end = actor.state.name;
  release(actor, parts);
  return Either.right({ steps, end });
}
