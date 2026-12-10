import { describe, expect, test } from "vite-plus/test";
import { HEADER, machine, run, squash } from "../fixture.ts";
import { chainApi } from "./chain-api.ts";

describe("chain-api keeps a JSDoc written inside an old call", () => {
  test("moves a JSDoc written before the options object onto its link", () => {
    const out = run(
      machine(`    m.on(idle,
      /** Goes busy when the user confirms. */
      { event: go, to: [busy], handler: () => ({ state: busy }) });`),
      [chainApi],
    );
    expect(squash(out).split("setup:(m)=>{")[1]).toBe(
      "m.state(idle)/**Goesbusywhentheuserconfirms.*/.on(go,{to:[busy],handler:()=>({state:busy})});},});",
    );
  });

  test("moves a JSDoc written before the state argument onto its link", () => {
    const out = run(
      machine(`    m.on(
      /** Idle is the start. */
      idle, { event: stop, to: [done], handler: () => ({ state: done }) });`),
      [chainApi],
    );
    expect(squash(out).split("setup:(m)=>{")[1]).toBe(
      "m.state(idle)/**Idleisthestart.*/.on(stop,{to:[done],handler:()=>({state:done})});},});",
    );
  });

  test("moves a JSDoc inside the arguments of an expression-position chain onto its link", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [busy], handler: () => ({ state: busy }) }).on(busy,
    /** Stops the work. */
    { event: stop, to: [done], handler: () => ({ state: done }) }),
});
`;
    const out = run(text, [chainApi]);
    expect(squash(out).split("setup:(m)=>")[1]).toBe(
      "(m.state(idle).on(go,{to:[busy],handler:()=>({state:busy})}),m.state(busy)/**Stopsthework.*/.on(stop,{to:[done],handler:()=>({state:done})})),});",
    );
  });
});
