/** Payloads whose types need more than a list of properties: branded values and a union of shapes. */
import { Actor, event, machine, state } from "@mantaq/core";

declare const brand: unique symbol;

type UserId = string & { readonly __brand: "UserId" };
type Cents = number & { readonly [brand]: "Cents" };

const open = state("open")();

const pay = event("PAY")<{
  user: UserId;
  amount: Cents;
  method: "card" | (string & {});
}>();
const notify = event("NOTIFY")<
  { via: "mail"; address: string; retry: boolean } | { via: "sms"; phone: number; retry: boolean }
>();
const greet = event("GREET")<UserId>();
const ping = event("PING")<{ count: number }>();
const pingByName = event("PING")<{ name: string }>();
const rate = event("RATE")<{ by: "user"; score: number } | { by: "app"; score: string }>();

export const payloadShapes = machine("payload-shapes", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [pay, notify, greet, rate, ping],
      states: [open],
      initial: open,
      setup: (m) => {
        m.state(open)
          .on(pay, { handler: () => ({}) })
          .on(notify, { handler: () => ({}) })
          .on(greet, { handler: () => ({}) })
          .on(rate, { handler: () => ({}) })
          .on(ping, { handler: () => ({}) });
      },
    }),
    helper: Actor({
      clock,
      inputs: [pingByName],
      states: [open],
      initial: open,
      setup: (m) => {
        m.state(open).on(pingByName, { handler: () => ({}) });
      },
    }),
  }),
});
