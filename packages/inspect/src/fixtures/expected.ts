/**
 * A counter with expectations next to it: the fuzzer reaches three bumps (a
 * never-see), and cannot reach a negative count (a must-see).
 */
import type { Expectations } from "../gate/expectations.ts";
import { Actor, event, machine, state } from "@mantaq/core";

/** Nothing has started yet. */
const idle = state("idle")();
/** The counter is running. */
const counting = state("counting")();
/** The count is finished. */
const done = state("done")().final();

/** The counter was started. */
const begin = event("begin")();
/** The count went up by one. */
const bump = event("bump")();
/** A note was attached to the count. */
const tag = event("tag")<{ note: string }>();
/** The counter was stopped. */
const finish = event("finish")();

export const expected = machine("expected", {
  create: ({ clock }) => {
    const initialContext: { count: number; note?: string } = { count: 0 };
    return {
      actor: Actor({
        inputs: [begin, bump, tag, finish],
        internal: [],
        states: [idle, counting, done],
        initial: idle,
        clock,
        context: initialContext,
        setup: (m) => {
          m.state(idle)
            /** Counting begins. */
            .on(begin, { to: [counting], handler: () => ({ state: counting }) });
          m.state(counting)
            /** The count goes up. */
            .on(bump, {
              to: [counting],
              handler: (_event, { context }) => {
                context.set({ count: context.get().count + 1 });
                return { state: counting };
              },
            })
            /** A tag is added. */
            .on(tag, {
              to: [counting],
              handler: (received, { context }) => {
                context.set({ ...context.get(), note: received.payload.note });
                return { state: counting };
              },
            })
            /** The count is finished. */
            .on(finish, { to: [done], handler: () => ({ state: done }) });
        },
      }),
    };
  },
});

export const expectedExpectations: Expectations<typeof expected> = {
  machine: "expected",
  states: { counting: { neverSee: [{ count: 3 }], mustSee: [{ count: -1 }] } },
};
