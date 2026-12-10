import { describe, expect, test } from "vite-plus/test";
import { HEADER, machine, run, squash } from "../fixture.ts";
import { chainApi } from "./chain-api.ts";
import ts from "typescript";

function syntaxErrors(text: string): number {
  return ts.transpileModule(text, { reportDiagnostics: true }).diagnostics?.length ?? 0;
}

describe("chain-api on a lone event option", () => {
  test("drops the trailing comma of a lone event so the output parses", () => {
    const out = run(
      machine(`    m.on(idle, {
      event: go,
    });`),
      [chainApi],
    );
    expect(syntaxErrors(out)).toBe(0);
    expect(squash(out).split("setup:(m)=>{")[1]).toBe("m.state(idle).on(go,{});},});");
  });
});

describe("chain-api on an expression-position chain with several links", () => {
  test("migrates a two-link chain of different states to one chain per state", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [busy], handler: () => ({ state: busy }) }).on(busy, { event: stop, to: [done], handler: () => ({ state: done }) }),
});
`;
    const out = run(text, [chainApi]);
    expect(syntaxErrors(out)).toBe(0);
    expect(squash(out).split("setup:(m)=>")[1]).toBe(
      "(m.state(idle).on(go,{to:[busy],handler:()=>({state:busy})}),m.state(busy).on(stop,{to:[done],handler:()=>({state:done})})),});",
    );
  });
});
