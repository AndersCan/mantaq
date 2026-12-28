import { Actor, event, state, VirtualClock } from "./index.ts";
import { expect, test } from "vite-plus/test";
import type { AnyStateRef } from "./state.ts";

test.each(["Any", "__error"])("a state named %s throws on construction", (name) => {
  const idle = state("idle")();
  const taken = state(name)();
  const poke = event("poke")();
  function build() {
    return Actor({
      inputs: [poke],
      states: [idle, taken],
      initial: idle,
      setup: (m) => {
        m.state(taken).on(poke, { to: [taken], handler: () => ({ state: taken }) });
      },
    });
  }
  expect(build).toThrow(`[Actor] state name "${name}" is reserved`);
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
        m.state(idle).on(poke, { to: [reserved], handler: () => ({ state: reserved }) });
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
