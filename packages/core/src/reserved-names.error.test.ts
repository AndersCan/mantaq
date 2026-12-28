import { Actor, event, state } from "./index.ts";
import { expect, test } from "vite-plus/test";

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
