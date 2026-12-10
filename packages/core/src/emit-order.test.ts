import { Actor, state, event } from "./index.ts";
import { expect, test } from "vite-plus/test";

const idle = state("idle")();
const router = state("router")();
const target = state("target")();
const begin = event("BEGIN")();
const chosen = event("CHOSEN")();
const note = event("NOTE")();

function build() {
  return Actor({
    inputs: [begin],
    internal: [chosen, note],
    states: [idle, router, target],
    initial: idle,
    setup: (m) => {
      m.state(idle).on(begin, {
        to: [router],
        handler: () => ({ state: router, emit: [chosen.create()] }),
      });
      m.state(router)
        .on(chosen, { to: [target], handler: () => ({ state: target }) })
        .effect({ name: "announce", sends: [note], fn: ({ emit }) => emit(note.create()) });
      m.state(target).on(note, { handler: () => ({}) });
    },
  });
}

test("a step's transition is reported before its handler's emit, and that before the new state's effect emit", () => {
  const actor = build();
  const order: string[] = [];
  actor.on("transition", {
    fn: ({ from, to, event: { type } }) => void order.push(`${from}->${to} by ${type}`),
  });
  actor.send(begin.create());
  expect(order).toEqual([
    "idle->router by BEGIN",
    "router->target by CHOSEN",
    "target->target by NOTE",
  ]);
  expect(actor.snapshot().path[0]).toBe("target");
});
