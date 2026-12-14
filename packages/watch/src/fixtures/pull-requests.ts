import type { Clock } from "@mantaq/core";
import { Actor, event, state } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";

/** A pull request was opened. */
export const prOpened = event("prOpened")<{ id: string }>();
/** A pull request was closed without merging. */
export const prClosed = event("prClosed")<{ id: string }>();
/** The tracker counted its open pull requests again. */
const counted = event("counted")();
/** A reviewer approved the pull request. */
export const approve = event("approve")();
/** The pull request was merged. */
export const merge = event("merge")();

/** The tracker follows its pull requests. */
const watching = state("watching")();
/** Waiting for a review. */
const open = state("open")();
/** Approved, waiting to be merged. */
const ready = state("ready")();
/** Merged: the tracker forgets it. */
const merged = state("merged")().final();

function pullRequest(clock: Clock) {
  return Actor({
    clock,
    inputs: [approve, merge],
    states: [open, ready, merged],
    initial: open,
    setup: (machine) => {
      machine.state(open).on(approve, { to: [ready], handler: () => ({ state: ready }) });
      machine.state(ready).on(merge, { to: [merged], handler: () => ({ state: merged }) });
    },
  });
}

/** A tracker with one child per open pull request in its `prs` map; a merged one is reaped. */
export function pullRequests(clock: Clock) {
  const prs = createActorMap(() => pullRequest(clock), { autoReap: true });
  const actor = Actor({
    clock,
    inputs: [prOpened, prClosed],
    outputs: [counted],
    states: [watching],
    initial: watching,
    context: { open: 0 },
    setup: (machine) => {
      machine
        .state(watching)
        .on(prOpened, {
          handler: (opened, { context }) => {
            prs.spawn(opened.payload.id);
            context.set({ open: context.get().open + 1 });
            return { emit: [counted.create()] };
          },
        })
        .on(prClosed, {
          handler: (closed, { context }) => {
            prs.kill(closed.payload.id);
            context.set({ open: context.get().open - 1 });
            return { emit: [counted.create()] };
          },
        });
    },
  });
  return { actor, prs };
}
