/**
 * Retry counter: each failure bumps `attempts` in context and stays put; the
 * eleventh locks out. Reaching `lockedOut` needs the same event 11 times in a
 * row, which no single-event mutation finds by luck.
 */
import { Actor, event, machine, state } from "@mantaq/core";

type RetryContext = { attempts: number };

/** No connection yet. */
const idle = state("idle")();
/** Trying to connect. */
const connecting = state("connecting")();
/** The connection is up. */
const connected = state("connected")().final();
/** Too many failed tries; locked out. */
const lockedOut = state("lockedOut")();

/** A connection attempt was requested. */
const connect = event("connect")();
/** The lockout was cleared. */
const reset = event("reset")();
/** The connection attempt failed. */
const failed = event("failed")<{ reason: string }>();
/** The connection opened. */
const opened = event("opened")();

export const retry = machine("retry", {
  create: ({ clock }) => {
    const initialContext: RetryContext = { attempts: 0 };
    return {
      actor: Actor({
        inputs: [connect, reset],
        internal: [failed, opened],
        states: [idle, connecting, connected, lockedOut],
        initial: idle,
        clock,
        context: initialContext,
        setup: (m) => {
          m.state(idle).on(connect, { to: [connecting], handler: () => ({ state: connecting }) });
          m.state(connecting)
            .on(failed, {
              to: [lockedOut],
              handler: (_event, { context }) => {
                const current = context.get();
                current.attempts += 1;
                context.set(current);
                if (current.attempts > 10) return { state: lockedOut };
                return {};
              },
            })
            .on(opened, {
              to: [connected],
              handler: (_event, { context }) => {
                const current = context.get();
                current.attempts = 0;
                context.set(current);
                return { state: connected };
              },
            });
          m.state(lockedOut).on(reset, {
            to: [idle],
            handler: (_event, { context }) => {
              const current = context.get();
              current.attempts = 0;
              context.set(current);
              return { state: idle };
            },
          });
        },
      }),
    };
  },
});
