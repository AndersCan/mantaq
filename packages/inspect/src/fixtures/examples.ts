/** Payload fields with `@example` tags, fitting and not. */
import { Actor, event, machine, state } from "@mantaq/core";

const idle = state("idle")();
const done = state("done")();

const save = event("save")<{
  /**
   * Where to reach them.
   * @example ana@example.com
   */
  email: string;
  /** @example "Ana Lima" */
  name: string;
  /** @example abc */
  amount: number;
  /** @example b */
  tier: "a" | "b";
  note: string;
  /** @example {"a":42} */
  tags: { a: number };
  /** @example nope{ */
  broken: string[];
  /** @example 2 */
  level: 1 | 2;
  /** @example c */
  size: "s" | "m";
}>();

export const examples = machine("examples", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [save],
        states: [idle, done],
        initial: idle,
        clock,
        context: {},
        setup: (m) => {
          m.state(idle).on(save, { to: [done], handler: () => ({ state: done }) });
        },
      }),
    };
  },
});
