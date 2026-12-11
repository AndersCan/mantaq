/**
 * A request that is sent, closed and then answered. `rememberedAsk` keeps the
 * code it sent in a variable its effect body fills, which the board page never
 * runs; `rememberedAskInContext` keeps it in context, written by a handler.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import type { Clock } from "@mantaq/core";
import { withTimeout } from "@mantaq/sugar";

const idle = state("idle")();
const sending = state("sending")();
const waiting = state("waiting")();
const closed = state("closed")();
const declined = state("declined")().final();

const ask = event("ask")();
const sent = event("sent")<{ code: string }>();
const close = event("close")();
const answer = event("answer")<{ code: string }>();

interface RememberedOptions {
  clock: Clock;
  inContext: boolean;
}

function remembered(options: RememberedOptions) {
  const { clock, inContext } = options;
  const initialContext: { codes: string[] } = { codes: [] };
  const fromEffect = new Set<string>();
  return Actor({
    inputs: [ask, close, answer],
    internal: [sent],
    states: [idle, sending, waiting, closed, declined],
    initial: idle,
    clock,
    context: initialContext,
    setup: (m) => {
      m.state(idle).on(ask, { to: [sending], handler: () => ({ state: sending }) });
      m.state(sending)
        .effect({
          name: "send",
          sends: [sent],
          fn: (input) => {
            fromEffect.add("a");
            return withTimeout(10, { input, event: () => sent.create({ code: "a" }) });
          },
        })
        .on(sent, {
          to: [waiting],
          handler: (each, { context }) => {
            if (inContext) context.set({ codes: [each.payload.code] });
            return { state: waiting };
          },
        });
      m.state(waiting).on(close, { to: [closed], handler: () => ({ state: closed }) });
      m.state(closed).on(answer, {
        to: [declined, closed],
        handler: (each, { context }) => {
          const known = inContext ? context.get().codes : [...fromEffect];
          return known.includes(each.payload.code) ? { state: declined } : { state: closed };
        },
      });
    },
  });
}

export const rememberedAsk = machine("rememberedAsk", {
  create: ({ clock }) => ({ actor: remembered({ clock, inContext: false }) }),
});

export const rememberedAskInContext = machine("rememberedAskInContext", {
  create: ({ clock }) => ({ actor: remembered({ clock, inContext: true }) }),
});
