import { describe, expect, test } from "vite-plus/test";
import { HEADER, machine, run, squash, withoutNotes } from "../fixture.ts";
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

  test("leaves the chain in its old form when a link nests another builder call", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [busy], handler: () => ({ state: busy }) }).on(busy, { event: stop, to: [done], handler: () => { m.effect(done); return { state: done }; } }),
});
`;
    const out = withoutNotes(run(text, [chainApi]));
    expect(out).toBe(text);
  });

  test("leaves the chain unchanged when a later link's options are not an object literal", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [busy], handler: () => ({ state: busy }) }).on(busy, opts),
});
`;
    expect(run(text, [chainApi])).toBe(text);
  });

  test("keeps two links on the same state in one chain without parentheses", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [busy], handler: () => ({ state: busy }) }).on(idle, { event: stop, to: [done], handler: () => ({ state: done }) }),
});
`;
    const out = run(text, [chainApi]);
    expect(syntaxErrors(out)).toBe(0);
    expect(squash(out).split("setup:(m)=>")[1]).toBe(
      "m.state(idle).on(go,{to:[busy],handler:()=>({state:busy})}).on(stop,{to:[done],handler:()=>({state:done})}),});",
    );
  });
});

describe("chain-api on a lone statement-form link that nests a builder call", () => {
  test("leaves the single link unchanged and rewrites only the nested call", () => {
    const out = run(
      machine(
        `    m.on(idle, { event: go, to: [busy], handler: () => { m.on(busy, { event: stop, to: [done], handler: () => ({ state: done }) }); return { state: busy }; } });`,
      ),
      [chainApi],
    );
    expect(syntaxErrors(out)).toBe(0);
    expect(squash(withoutNotes(out)).split("setup:(m)=>{")[1]).toBe(
      "m.on(idle,{event:go,to:[busy],handler:()=>{m.state(busy).on(stop,{to:[done],handler:()=>({state:done})});return{state:busy};}});},});",
    );
  });
});

describe("chain-api on a lone expression-position link that nests a builder call", () => {
  test("keeps the single link in place and rewrites only the nested call", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [busy], handler: () => { m.on(busy, { event: stop, to: [done], handler: () => ({ state: done }) }); return { state: busy }; } }),
});
`;
    expect(squash(withoutNotes(run(text, [chainApi]))).split("setup:(m)=>")[1]).toBe(
      "m.on(idle,{event:go,to:[busy],handler:()=>{m.state(busy).on(stop,{to:[done],handler:()=>({state:done})});return{state:busy};}}),});",
    );
  });
});

test("a file with CRLF line endings keeps them in every rewritten line", () => {
  const source = machine(
    `    m.on(idle, { event: go, to: [busy], handler: () => ({ state: busy }) });
    m.on(idle, { event: back, handler: () => ({}) });`,
  );
  const migrated = run(source.replaceAll("\n", "\r\n"), [chainApi]);
  expect(migrated).toContain("m.state(idle)\r\n");
  expect(migrated).toBe(run(source, [chainApi]).replaceAll("\n", "\r\n"));
});
