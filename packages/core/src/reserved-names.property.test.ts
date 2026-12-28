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

test.each(["Any", "__error"])(
  "a handler that returns the undeclared reserved state %s enters the error state",
  (name) => {
    const idle = state("idle")();
    const poke = event("poke")();
    const declared: AnyStateRef[] = [idle];
    const actor = Actor({
      inputs: [poke],
      states: declared,
      initial: idle,
      setup: (m) => {
        const reserved: AnyStateRef = state(name)();
        m.state(idle).on(poke, { to: declared, handler: () => ({ state: reserved }) });
      },
    });
    actor.send(poke.create());
    const { error } = actor.snapshot();
    const cause: unknown = error?.error;
    expect({
      state: actor.state.name,
      reason: error?.reason,
      message: cause instanceof Error ? cause.message : undefined,
    }).toEqual({
      state: "__error",
      reason: "transition",
      message: `[Actor] state name "${name}" is reserved`,
    });
  },
);

test.each(["Any", "__error"])(
  "a transition target named %s is rejected at construction, from a state or m.any()",
  (name) => {
    const idle = state("idle")();
    const poke = event("poke")();
    const reserved: AnyStateRef = state(name)();
    const declared: AnyStateRef[] = [idle];
    const handler = { to: [reserved], handler: () => ({ state: reserved }) };
    const message = `[Actor] state name "${name}" is reserved`;
    expect(() =>
      Actor({
        inputs: [poke],
        states: declared,
        initial: idle,
        setup: (m) => m.state(idle).on(poke, handler),
      }),
    ).toThrow(message);
    expect(() =>
      Actor({
        inputs: [poke],
        states: declared,
        initial: idle,
        setup: (m) => m.any().on(poke, handler),
      }),
    ).toThrow(message);
  },
);

test("a throwing constructor on a shared clock does not break its advance()", () => {
  const clock = VirtualClock();
  const ok = state("ok")();
  const bad = state("Any")();
  const poke = event("poke")();
  expect(() =>
    Actor({ inputs: [poke], states: [bad], initial: bad, clock, setup: () => {} }),
  ).toThrow(`[Actor] state name "Any" is reserved`);
  Actor({ inputs: [poke], states: [ok], initial: ok, clock, setup: () => {} });
  expect(() => clock.advance(1)).not.toThrow();
});

test.each(["Any", "__error"])(
  "an m.any() handler whose target is the undeclared reserved state %s enters the error state",
  (name) => {
    const idle = state("idle")();
    const poke = event("poke")();
    const declared: AnyStateRef[] = [idle];
    const actor = Actor({
      inputs: [poke],
      states: declared,
      initial: idle,
      setup: (m) => {
        const reserved: AnyStateRef = state(name)();
        m.any().on(poke, { to: declared, handler: () => ({ state: reserved }) });
      },
    });
    actor.send(poke.create());
    const { error } = actor.snapshot();
    const cause: unknown = error?.error;
    expect({
      state: actor.state.name,
      reason: error?.reason,
      message: cause instanceof Error ? cause.message : undefined,
    }).toEqual({
      state: "__error",
      reason: "transition",
      message: `[Actor] state name "${name}" is reserved`,
    });
  },
);

test.each(["Any", "__error"])(
  "an undeclared initial state named %s is rejected before the actor exists",
  (name) => {
    const poke = event("poke")();
    const reserved: AnyStateRef = state(name)();
    const idle = state("idle")();
    const declared: AnyStateRef[] = [idle];
    const clock = VirtualClock();
    expect(() =>
      Actor<AnyStateRef[], [typeof poke], [], [], Record<string, unknown>, VirtualClock>({
        inputs: [poke],
        states: declared,
        initial: reserved,
        clock,
        setup: () => {},
      }),
    ).toThrow(`[Actor] initial state "${name}" not found in declared states [idle]`);
    Actor({ inputs: [poke], states: declared, initial: idle, clock, setup: () => {} });
    expect(() => clock.advance(1)).not.toThrow();
  },
);
