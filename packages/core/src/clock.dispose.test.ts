import { Actor, VirtualClock, event, state } from "./index.ts";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { expect, test } from "vite-plus/test";

function makeActor(clock: VirtualClock, options: { context: { id: number } }) {
  const go = event("GO")();
  const idle = state("idle")();
  return Actor({
    inputs: [go],
    states: [idle],
    initial: idle,
    context: options.context,
    clock,
    setup: (m) => {
      m.state(idle).on(go, { handler: () => ({}) });
    },
  });
}

test("a clock that outlives a disposed actor does not keep the actor's memory", async () => {
  setFlagsFromString("--expose-gc");
  const collect: () => void = runInNewContext("gc");
  const clock = VirtualClock();

  function start(options: { isDisposed: boolean }): WeakRef<object> {
    const context = { id: 1 };
    const actor = makeActor(clock, { context });
    if (options.isDisposed) actor.dispose();
    return new WeakRef(context);
  }
  const live = start({ isDisposed: false });
  const disposed = start({ isDisposed: true });

  // A WeakRef holds its target until the current task ends.
  await new Promise((resolve) => setTimeout(resolve));
  collect();
  clock.advance(1);
  expect([live.deref() !== undefined, disposed.deref() !== undefined]).toEqual([true, false]);
});
