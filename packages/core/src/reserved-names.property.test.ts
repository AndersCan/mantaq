import { Actor, event, state, VirtualClock } from "./index.ts";
import { Either } from "@mantaq/utils";
import { anyName, fc, runProperty } from "@mantaq/pbt";
import { expect, test } from "vite-plus/test";
import type { AnyStateRef } from "./state.ts";

const RESERVED = ["Any", "__error"];

test("a state can have every name but the reserved ones, at any place in the list", () => {
  runProperty(
    fc.tuple(fc.oneof(anyName, fc.constantFrom(...RESERVED)), fc.boolean()),
    ([name, isFirst]) => {
      const start = state("start state")();
      const other = state(name)();
      const built = Either.from(() =>
        Actor({
          inputs: [],
          states: isFirst ? [other, start] : [start, other],
          initial: start,
          setup: () => {},
        }),
      );
      const [failure] = built;
      const message = failure instanceof Error ? failure.message : undefined;
      const expected = RESERVED.includes(name)
        ? `[Actor] state name "${name}" is reserved`
        : undefined;
      return message === expected;
    },
  );
});

test.each(RESERVED)(
  "a transition target named %s throws at construction, on a state or m.any()",
  (name) => {
    const idle: AnyStateRef = state("idle")();
    const poke = event("poke")();
    const target: AnyStateRef = state(name)();
    const targets: AnyStateRef[] = [target];
    const handler = { to: targets, handler: () => ({ state: target }) };
    const message = `[Actor] state name "${name}" is reserved`;
    expect(() =>
      Actor({
        inputs: [poke],
        states: [idle],
        initial: idle,
        setup: (m) => m.state(idle).on(poke, handler),
      }),
    ).toThrow(message);
    expect(() =>
      Actor({
        inputs: [poke],
        states: [idle],
        initial: idle,
        setup: (m) => m.any().on(poke, handler),
      }),
    ).toThrow(message);
  },
);

test.each(RESERVED)(
  "a constructor that throws on %s leaves the shared clock advanceable",
  (name) => {
    const idle = state("idle")();
    const reserved: AnyStateRef = state(name)();
    const poke = event("poke")();
    const cases: { states: AnyStateRef[]; message: string }[] = [
      { states: [reserved], message: `[Actor] state name "${name}" is reserved` },
      { states: [idle], message: `[Actor] initial state "${name}" not found` },
    ];
    for (const { states, message } of cases) {
      const clock = VirtualClock();
      expect(() =>
        Actor({ inputs: [poke], states, initial: reserved, clock, setup: () => {} }),
      ).toThrow(message);
      Actor({ inputs: [poke], states: [idle], initial: idle, clock, setup: () => {} });
      expect(() => clock.advance(1)).not.toThrow();
    }
  },
);

test.each(RESERVED)(
  "a handler that returns the undeclared %s state enters the error state",
  (name) => {
    const idle = state("idle")();
    const poke = event("poke")();
    const reserved: AnyStateRef = state(name)();
    const declared: AnyStateRef[] = [idle];
    const actor = Actor({
      inputs: [poke],
      states: declared,
      initial: idle,
      setup: (m) => m.state(idle).on(poke, { to: declared, handler: () => ({ state: reserved }) }),
    });
    actor.send(poke.create());
    expect(actor.state.name).toBe("__error");
    expect(actor.snapshot().error?.reason).toBe("transition");
  },
);
