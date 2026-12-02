/**
 * One machine whose effects arm `withTimeout` in each shape the source reader meets: a literal, a
 * `const`, a computed length, two calls for one event, a local function of the same name.
 */
import { Actor, event, machine, state } from "@mantaq/core";
import type { EffectInput, InternalEvent } from "@mantaq/core";
import { armLater } from "./sugar/later.ts";
import { withTimeout as sugarTimeout } from "@mantaq/sugar";

const DEADLINE = 900_000;

const literal = state("literal")();
const constant = state("constant")();
const computed = state("computed")();
const zero = state("zero")();
const twice = state("twice")();
const local = state("local")();
const helper = state("helper")();
const mixed = state("mixed")();
const negative = state("negative")();
const fromContext = state("fromContext")();
const variable = state("variable")();
const loose = state("loose")();
const later = state("later")();
const shared = state("shared")();
const timing = state("timing")();
const done = state("done")().final();

const expired = event("expired")();
const tooSlow = event("tooSlow")();
const start = event("start")();

interface LocalTimeout {
  event: () => unknown;
}

function withTimeout(_ms: number, _options: LocalTimeout): void {}

/** A `withTimeout` armed from a helper in this file: the reader reads the effect's own options only. */
function arm(input: EffectInput<unknown, unknown, ReturnType<typeof expired.create>>): void {
  sugarTimeout(800, { input, event: () => expired.create() });
}

export const timeouts = machine("effect-timeouts", {
  create: ({ clock }) => {
    // A region whose state arms a timer: its state id is dotted, so the reader keys it by local name.
    const timer = Actor({
      clock,
      inputs: [start],
      internal: [expired],
      states: [timing],
      initial: timing,
      setup: (m) => {
        m.effect(timing, {
          name: "pause",
          sends: [expired],
          fn: (input) => sugarTimeout(800, { input, event: () => expired.create() }),
        });
      },
    });
    const actor = Actor({
      inputs: [start],
      internal: [expired, tooSlow],
      states: [
        literal,
        constant,
        computed,
        zero,
        twice,
        local,
        helper,
        mixed,
        negative,
        fromContext,
        variable,
        loose,
        later,
        shared,
        done,
      ],
      initial: literal,
      clock,
      context: { ms: 800 },
      regions: { timer },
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
        m.effect(helper, {
          name: "armed",
          sends: [expired],
          fn: (input) => arm(input),
        });
        m.effect(mixed, {
          name: "both",
          sends: [expired, tooSlow],
          fn: (input) => {
            sugarTimeout(800, { input, event: () => expired.create() });
            sugarTimeout(2000, { input, event: () => tooSlow.create() });
          },
        });
        m.effect(negative, {
          name: "backwards",
          sends: [expired],
          fn: (input) => sugarTimeout(-1, { input, event: () => expired.create() }),
        });
        m.effect(fromContext, {
          name: "fromContext",
          sends: [expired],
          fn: (input) =>
            sugarTimeout(input.context.get().ms, { input, event: () => expired.create() }),
        });
        m.effect(variable, {
          name: "options",
          sends: [expired],
          fn: (input) => {
            const options = { input, event: () => expired.create() };
            sugarTimeout(800, options);
          },
        });
        m.effect(loose, {
          name: "widened",
          fn: (input) => sugarTimeout(800, { input, event: (): InternalEvent => expired.create() }),
        });
        m.effect(later, {
          name: "helperInSugar",
          sends: [expired],
          fn: () => armLater(800, { event: () => expired.create() }),
        });
        const sharedOptions = {
          name: "shared",
          sends: [expired],
          fn: (input: EffectInput<{ ms: number }, unknown, { type: "expired" }>) =>
            sugarTimeout(800, { input, event: () => expired.create() }),
        };
        m.effect(shared, sharedOptions);
        m.on(literal, { event: start, to: [done], handler: () => ({ state: done }) });
      },
    });
    return actor;
  },
});
