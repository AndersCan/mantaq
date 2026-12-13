import type { VizLiveState, VizStep } from "../../schema.ts";
import type { ViewState } from "../mount/view-state.ts";

export interface ArrivalOptions {
  /** The state a watched driver reported for a message it took. */
  state: VizLiveState;
}

/** What the view did with an arrived state: took it, after dropping `dropped` oldest steps, or must replay. */
export type Arrival = { kind: "taken"; dropped: number } | { kind: "replay" };

/**
 * Takes a state a watched driver reported into the view, as a clicked step is taken, or says the view must
 * replay. A replay leaves the view untouched; a taken state replaces `live`, `afters` and `lasts` in place and
 * leaves every other field alone.
 */
export function arrival(view: ViewState, options: ArrivalOptions): Arrival {
  const { live } = view;
  if (live === null) return { kind: "replay" };
  const [firstState] = options.state.steps;
  let dropped = 0;
  const startMoved =
    live.steps.length > 0 && firstState !== undefined && firstState !== live.steps[0];
  if (startMoved) {
    dropped = indexOfStep(live.steps, firstState);
    if (dropped === -1) return { kind: "replay" };
  }
  const kept = live.steps.length - dropped;
  const grown = options.state.steps.length - kept;
  if (grown !== 0 && grown !== 1) return { kind: "replay" };
  const afters = view.afters.slice(dropped);
  const lasts = view.lasts.slice(dropped);
  if (grown === 0) {
    if (afters.length > 0) afters[afters.length - 1] = options.state.after;
    if (options.state.last !== null && lasts.length > 0) {
      lasts[lasts.length - 1] = options.state.last;
    }
  } else {
    afters.push(options.state.after);
    lasts.push(options.state.last);
  }
  view.live = options.state;
  view.afters = afters;
  view.lasts = lasts;
  return { kind: "taken", dropped };
}

function indexOfStep(steps: ReadonlyArray<VizStep>, target: VizStep): number {
  let index = 0;
  for (const step of steps) {
    if (step === target) return index;
    index += 1;
  }
  return -1;
}

export interface DroppedSinceOptions {
  /** The steps the watched driver keeps now (`VizDriver.watched()`). */
  watched: ReadonlyArray<VizStep>;
}

/**
 * How many of the view's numbered steps the watched driver dropped since the view last took a state. Rewinding
 * to the view's step i means rewinding to the driver's step i minus this count. Steps are compared by identity.
 */
export function droppedSince(view: ViewState, options: DroppedSinceOptions): number {
  const { live } = view;
  if (live === null || live.steps.length === 0) return 0;
  const [first] = options.watched;
  if (first === undefined) return live.steps.length;
  const index = indexOfStep(live.steps, first);
  return index === -1 ? live.steps.length : index;
}
