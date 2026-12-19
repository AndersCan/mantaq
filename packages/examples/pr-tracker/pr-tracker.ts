/**
 * A tracker that follows a repository's pull requests: one child actor per open
 * pull request, in its `prs` actor map. The app sends the tracker what the code
 * host reports, and the tracker passes each review and merge to its child.
 */
import type { Clock } from "@mantaq/core";
import { Actor, event, machine, state } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";

/** The tracker follows its pull requests. */
const tracking = state("tracking")();
/** Waiting for a review. */
const inReview = state("inReview")();
/** A reviewer asked for changes. */
const changesRequested = state("changesRequested")();
/** A reviewer approved it. */
const approved = state("approved")();
/** Merged: the tracker forgets it. */
const merged = state("merged")().final();

/** The code host reports a new pull request. */
export const prOpened = event("prOpened")<{ id: string }>();
/** The code host reports an approving review. */
export const prApproved = event("prApproved")<{ id: string }>();
/** The code host reports a review that asks for changes. */
export const prChangesRequested = event("prChangesRequested")<{ id: string }>();
/** The code host reports new commits. */
export const prPushed = event("prPushed")<{ id: string }>();
/** The code host reports a merge. */
export const prMerged = event("prMerged")<{ id: string }>();
/** The code host reports a pull request closed without a merge. */
export const prClosed = event("prClosed")<{ id: string }>();

/** A reviewer approved this pull request. */
const approve = event("approve")();
/** A reviewer asked for changes. */
const requestChanges = event("requestChanges")();
/** The author pushed new commits. */
const push = event("push")();
/** This pull request was merged. */
const merge = event("merge")();

function pullRequest(clock: Clock) {
  return Actor({
    clock,
    inputs: [approve, requestChanges, push, merge],
    states: [inReview, changesRequested, approved, merged],
    initial: inReview,
    setup: (m) => {
      m.state(inReview)
        .on(approve, { to: [approved], handler: () => ({ state: approved }) })
        .on(requestChanges, {
          to: [changesRequested],
          handler: () => ({ state: changesRequested }),
        })
        .on(merge, { to: [merged], handler: () => ({ state: merged }) });
      m.state(changesRequested)
        .on(push, {
          to: [inReview],
          handler: () => ({ state: inReview }),
        })
        .on(merge, { to: [merged], handler: () => ({ state: merged }) });
      m.state(approved)
        .on(merge, { to: [merged], handler: () => ({ state: merged }) })
        .on(push, { to: [inReview], handler: () => ({ state: inReview }) });
    },
  });
}

export const prTracker = machine("prTracker", {
  create: ({ clock }) => {
    // A merged pull request reaches its final state and leaves the map.
    const prs = createActorMap(() => pullRequest(clock), { autoReap: true });
    const actor = Actor({
      clock,
      inputs: [prOpened, prApproved, prChangesRequested, prPushed, prMerged, prClosed],
      states: [tracking],
      initial: tracking,
      // How many pull requests are open, and how many the tracker saw merged.
      context: { open: 0, merged: 0 },
      setup: (m) => {
        m.state(tracking)
          .on(prOpened, {
            handler: ({ payload }, { context }) => {
              prs.ensure(payload.id);
              context.set({ ...context.get(), open: prs.keys().length });
            },
          })
          .on(prApproved, {
            handler: ({ payload }) => {
              prs.send(payload.id, approve.create());
            },
          })
          .on(prChangesRequested, {
            handler: ({ payload }) => {
              prs.send(payload.id, requestChanges.create());
            },
          })
          .on(prPushed, {
            handler: ({ payload }) => {
              prs.send(payload.id, push.create());
            },
          })
          .on(prMerged, {
            handler: ({ payload }, { context }) => {
              if (!prs.has(payload.id)) return;
              prs.send(payload.id, merge.create());
              const { merged: count } = context.get();
              context.set({ open: prs.keys().length, merged: count + 1 });
            },
          })
          .on(prClosed, {
            handler: ({ payload }, { context }) => {
              prs.kill(payload.id);
              context.set({ ...context.get(), open: prs.keys().length });
            },
          });
      },
    });
    return { actor, prs };
  },
});
