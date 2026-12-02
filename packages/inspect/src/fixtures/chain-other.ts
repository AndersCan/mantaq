import { Actor, event, state } from "@mantaq/core";

const a = state("a")();
const advance = event("GO")();
const tools = {
  make: () => ({
    on: (_event: unknown, _options: unknown) => undefined,
    effect: (_definition: unknown) => undefined,
  }),
};

export const other = Actor({
  inputs: [advance],
  states: [a],
  initial: a,
  setup: (m) => {
    m.state(a).on(advance, { handler: () => ({}) });
  },
});

export function elsewhere(): void {
  tools.make().on(advance, { handler: () => ({}) });
  tools.make().effect({ name: "work", fn: () => undefined });
}
