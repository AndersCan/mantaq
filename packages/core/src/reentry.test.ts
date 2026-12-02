import { Actor, state, event } from "./index.ts";
import { expect, test, describe } from "vite-plus/test";

describe("stay versus self-transition", () => {
  const running = state("running")();
  const poke = event("poke")();
  const restart = event("restart")();

  function build(log: string[]) {
    return Actor({
      inputs: [poke, restart],
      states: [running],
      initial: running,
      setup: (m) => {
        m.state(running)
          .effect({
            name: "work",
            fn: ({ signal }) => {
              log.push("start");
              signal.addEventListener("abort", () => log.push("abort"));
            },
          })
          .on(restart, { to: [running], handler: () => ({ state: running }) });
        m.any().on(poke, { handler: () => ({}) });
      },
    });
  }

  test("returning {} keeps the running effect untouched", () => {
    const log: string[] = [];
    const actor = build(log);
    actor.send(poke.create());
    expect(log).toEqual(["start"]);
  });

  test("returning the current state aborts the effect and runs it again", () => {
    const log: string[] = [];
    const actor = build(log);
    actor.send(restart.create());
    expect(log).toEqual(["start", "abort", "start"]);
  });
});
