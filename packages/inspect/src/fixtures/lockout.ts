/**
 * Lockout counter bumped by a two-step cycle: `submit` leaves `signedOut`,
 * `rejected` returns to it and counts. The third rejection locks out, so the
 * loop body is the pair `submit, rejected`, not `rejected` alone (which
 * `signedOut` ignores).
 */
import { Actor, event, machine, state } from "@mantaq/core";

const signedOut = state("signedOut")();
const checking = state("checking")();
const lockedOut = state("lockedOut")();

const submit = event("submit")();
const rejected = event("rejected")();

export const lockout = machine("lockout", {
  create: ({ clock }) => {
    const initialContext: { failedAttempts: number } = { failedAttempts: 0 };
    return {
      actor: Actor({
        inputs: [submit],
        internal: [rejected],
        states: [signedOut, checking, lockedOut],
        initial: signedOut,
        clock,
        context: initialContext,
        setup: (m) => {
          m.state(signedOut).on(submit, { to: [checking], handler: () => ({ state: checking }) });
          m.state(checking).on(rejected, {
            to: [signedOut, lockedOut],
            handler: (_event, { context }) => {
              const failedAttempts = context.get().failedAttempts + 1;
              context.set({ failedAttempts });
              return { state: failedAttempts >= 3 ? lockedOut : signedOut };
            },
          });
        },
      }),
    };
  },
});
