/**
 * One machine whose effects arm `withTimeout` in each shape the source reader meets: a literal, a
 * `const`, a computed length, two calls for one event, a local function of the same name.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import { withTimeout as sugarTimeout } from "@mantaq/sugar";

const DEADLINE = 900_000;

const literal = state("literal")();
const constant = state("constant")();
const computed = state("computed")();
const zero = state("zero")();
const twice = state("twice")();
const local = state("local")();
const done = state("done")().final();

const expired = event("expired")();
const start = event("start")();

interface LocalTimeout {
  event: () => unknown;
}

function withTimeout(_ms: number, _options: LocalTimeout): void {}

export const timeouts = machine("effect-timeouts", {
  create: ({ clock }) => {
    const actor = Actor({
      inputs: [start],
      internal: [expired],
      states: [literal, constant, computed, zero, twice, local, done],
      initial: literal,
      clock,
      context: {},
      setup: (m) => {
        m.effect(literal, {
          name: "fixed",
          sends: [expired],
          fn: (input) => sugarTimeout(800, { input, event: () => expired.create() }),
        });
        m.effect(constant, {
          name: "deadline",
          sends: [expired],
          fn: (input) => sugarTimeout(DEADLINE, { input, event: () => expired.create() }),
        });
        m.effect(computed, {
          name: "sum",
          sends: [expired],
          fn: (input) => sugarTimeout(30 * 1000, { input, event: () => expired.create() }),
        });
        m.effect(zero, {
          name: "instant",
          sends: [expired],
          fn: (input) => sugarTimeout(0, { input, event: () => expired.create() }),
        });
        m.effect(twice, {
          name: "dup",
          sends: [expired],
          fn: (input) => {
            sugarTimeout(800, { input, event: () => expired.create() });
            sugarTimeout(500, { input, event: () => expired.create() });
          },
        });
        m.effect(local, {
          name: "mine",
          sends: [expired],
          fn: () => withTimeout(800, { event: () => expired.create() }),
        });
        m.on(literal, { event: start, to: [done], handler: () => ({ state: done }) });
      },
    });
    return actor;
  },
});
