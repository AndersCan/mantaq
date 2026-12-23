/**
 * Handler shapes the branch reader must read exactly: statements after an `if`,
 * throws, spreads and computed keys in the returned literal, wrapped
 * expressions, nested ternaries, and payload reads through destructuring.
 */
import { Actor, event, machine, state } from "@mantaq/core";

type Shape = { ok: boolean; amount: number; x: boolean; y: boolean };

const idle = state("idle")();
const a = state("a")();
const b = state("b")();
const c = state("c")();

const ifThenReturns = event("ifThenReturns")<Shape>();
const ifElseReturns = event("ifElseReturns")<Shape>();
const fallsOff = event("fallsOff")<Shape>();
const throwsFirst = event("throwsFirst")<Shape>();
const spreadOnly = event("spreadOnly")<Shape>();
const spreadAfterState = event("spreadAfterState")<Shape>();
const spreadBeforeState = event("spreadBeforeState")<Shape>();
const computedKey = event("computedKey")<Shape>();
const wrappedReturn = event("wrappedReturn")<Shape>();
const wrappedState = event("wrappedState")<Shape>();
const nestedTernary = event("nestedTernary")<Shape>();
const directRead = event("directRead")<Shape>();
const destructuredParam = event("destructuredParam")<Shape>();
const nestedParam = event("nestedParam")<Shape>();
const aliasedParam = event("aliasedParam")<Shape>();
const constDestructured = event("constDestructured")<Shape>();
const restAndDefault = event("restAndDefault")<Partial<Shape>>();
const nestedGuard = event("nestedGuard")<Shape>();
const nestedElse = event("nestedElse")<Shape>();
const bothArms = event("bothArms")<Shape>();

const extra = { note: 1 };
const toA = { state: a };
const stateKey = "state";

export const handlerShapes = machine("handler-shapes", {
  create: ({ clock }) => ({
    actor: Actor({
      clock,
      inputs: [
        ifThenReturns,
        ifElseReturns,
        fallsOff,
        throwsFirst,
        spreadOnly,
        spreadAfterState,
        spreadBeforeState,
        computedKey,
        wrappedReturn,
        wrappedState,
        nestedTernary,
        directRead,
        destructuredParam,
        nestedParam,
        aliasedParam,
        constDestructured,
        restAndDefault,
        nestedGuard,
        nestedElse,
        bothArms,
      ],
      states: [idle, a, b, c],
      initial: idle,
      setup: (m) => {
        m.state(idle).on(ifThenReturns, {
          to: [a, b],
          handler: (e) => {
            if (e.payload.ok) {
              return { state: a };
            } else {
              const note = 1;
              void note;
            }
            return { state: b };
          },
        });
        m.state(idle).on(ifElseReturns, {
          to: [a, b],
          handler: (e) => {
            if (e.payload.ok) {
              const note = 1;
              void note;
            } else {
              return { state: a };
            }
            return { state: b };
          },
        });
        m.state(idle).on(fallsOff, {
          to: [a],
          handler: (e) => {
            if (e.payload.ok) {
              return { state: a };
            }
            const note = 1;
            void note;
          },
        });
        m.state(idle).on(throwsFirst, {
          to: [a],
          handler: (e) => {
            if (e.payload.ok) {
              throw new Error("refused");
            }
            return { state: a };
          },
        });
        m.state(idle).on(spreadOnly, {
          to: [a],
          handler: () => ({ ...toA }),
        });
        m.state(idle).on(spreadAfterState, {
          to: [a],
          handler: () => ({ state: a, ...extra }),
        });
        m.state(idle).on(spreadBeforeState, {
          to: [a],
          handler: () => ({ ...extra, state: a }),
        });
        m.state(idle).on(computedKey, {
          to: [a],
          handler: () => ({ [stateKey]: a }),
        });
        m.state(idle).on(wrappedReturn, {
          to: [a],
          handler: () => ({ state: a }) as const,
        });
        m.state(idle).on(wrappedState, {
          to: [a, b],
          handler: (e) => ({ state: e.payload.ok ? a : b }),
        });
        m.state(idle).on(nestedTernary, {
          to: [a, b, c],
          handler: (e) => ({ state: e.payload.x ? a : e.payload.y ? b : c }),
        });
        m.state(idle).on(directRead, {
          to: [a, b],
          handler: (e) => ({ state: e.payload.amount > 5 ? a : b }),
        });
        m.state(idle).on(destructuredParam, {
          to: [a, b],
          handler: ({ payload }) => ({ state: payload.amount > 5 ? a : b }),
        });
        m.state(idle).on(nestedParam, {
          to: [a, b],
          handler: ({ payload: { amount } }) => ({ state: amount > 5 ? a : b }),
        });
        m.state(idle).on(aliasedParam, {
          to: [a, b],
          handler: ({ payload: p }) => ({ state: p.amount > 5 ? a : b }),
        });
        m.state(idle).on(constDestructured, {
          to: [a, b],
          handler: (e) => {
            const { payload } = e;
            return { state: payload.amount > 5 ? a : b };
          },
        });
        m.state(idle).on(restAndDefault, {
          to: [a, b],
          handler: ({ payload: { amount = 2, ...others } }) => ({
            state: amount > 5 ? a : others.ok ? b : a,
          }),
        });
        m.state(idle).on(nestedGuard, {
          to: [a, b],
          handler: (e) => {
            if (e.payload.ok) {
              if (e.payload.amount > 5) return { state: a };
            }
            return { state: b };
          },
        });
        m.state(idle).on(nestedElse, {
          to: [a, b],
          handler: (e) => {
            if (e.payload.ok) {
              const note = 1;
              void note;
            } else if (e.payload.amount > 5) return { state: a };
            return { state: b };
          },
        });
        m.state(idle).on(bothArms, {
          to: [a, b, c],
          handler: (e) => {
            if (e.payload.ok) {
              if (e.payload.amount > 5) return { state: a };
            } else {
              if (e.payload.amount > 9 || e.payload.amount < 1) return { state: b };
            }
            return { state: c };
          },
        });
      },
    }),
  }),
});
