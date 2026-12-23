import { state } from "./state.ts";
import { Subscribers } from "./subscribers.ts";
import { fc, runProperty } from "@mantaq/pbt";
import { describe, test } from "vite-plus/test";

type SubscribeTo = (subs: Subscribers<unknown>, fn: () => void) => () => void;
type Emit = (subs: Subscribers<unknown>) => void;

const event = { type: "GO" };
const errorInfo = {
  error: new Error("boom"),
  state: state("idle")(),
  context: {},
  event,
  reason: "effect" as const,
};
const channels: Array<{ add: SubscribeTo; emit: Emit }> = [
  {
    add: (subs, fn) => subs.addChange(fn),
    emit: (subs) => subs.emitChange({ path: [], context: {}, regions: {}, done: false }),
  },
  { add: (subs, fn) => subs.addDone(fn), emit: (subs) => subs.emitDone() },
  {
    add: (subs, fn) => subs.addTransition(fn),
    emit: (subs) =>
      subs.emitTransition({ event, from: "a", to: "a", transitioned: false, effects: [] }),
  },
  { add: (subs, fn) => subs.addError(fn), emit: (subs) => subs.emitError(errorInfo) },
  { add: (subs, fn) => subs.addOutput(fn), emit: (subs) => subs.emitOutput(event) },
];

describe("Subscribers property tests", () => {
  test("a function is called once per event while any of its subscriptions is live", () => {
    runProperty(
      fc.record({
        channel: fc.constantFrom(...channels),
        subscriptions: fc.integer({ min: 1, max: 4 }),
        // Which subscription ends at each step; one may end more than once.
        ends: fc.array(fc.nat({ max: 3 }), { maxLength: 8 }),
      }),
      ({ channel, subscriptions, ends }) => {
        const subs = Subscribers<unknown>();
        let calls = 0;
        const fn = () => calls++;
        const unsubscribes = Array.from({ length: subscriptions }).map(() => channel.add(subs, fn));
        const live = new Set(unsubscribes);
        for (const end of ends) {
          const unsubscribe = unsubscribes[end % subscriptions];
          if (unsubscribe === undefined) return false;
          unsubscribe();
          live.delete(unsubscribe);
          calls = 0;
          channel.emit(subs);
          if (calls !== (live.size > 0 ? 1 : 0)) return false;
        }
        return true;
      },
    );
  });
});
