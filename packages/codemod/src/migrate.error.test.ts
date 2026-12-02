import { describe, expect, test } from "vite-plus/test";
import { HEADER, machine, run, squash } from "./fixture.ts";
import { chainApi } from "./transforms/chain-api.ts";
import { declareTargets } from "./transforms/declare-targets.ts";
import { eventKey } from "./transforms/event-key.ts";

test("marks a non-literal target as unresolved", () => {
  const out = run(
    machine(`    const dynamic = state(String(1))();
    m.on(idle, { eventRef: go, handler: () => ({ state: dynamic }) });`),
    [declareTargets],
  );
  expect(out).toContain("/* codemod: unresolved <non-literal state> */");
});

test("marks a target bound only inside the handler as unresolved", () => {
  const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
export function setup(m: ActorBuilder<[typeof idle, typeof busy], [typeof go], [], [], unknown>) {
  m.on(idle, { eventRef: go, handler: () => { const next = busy; return { state: next }; } });
}
`;
  expect(squash(run(text, [declareTargets]))).toContain("to:[/*codemod:unresolvedbusy*/]");
});

describe("chain-api leaves what it cannot rewrite", () => {
  test("a call without options", () => {
    const text = machine(`    m.on(idle);
    m.effect(busy);`);
    expect(run(text, [chainApi])).toBe(text);
  });

  test("options that are not an object literal", () => {
    const text = machine(`    m.on(idle, opts);`);
    expect(run(text, [chainApi])).toBe(text);
  });

  test("options with a spread", () => {
    const text = machine(`    m.on(idle, { ...base, event: go, handler: h });`);
    expect(run(text, [chainApi])).toBe(text);
  });

  test("options without an event", () => {
    const text = machine(`    m.on(idle, { handler: h });`);
    expect(run(text, [chainApi])).toBe(text);
  });

  test("an event written as a method", () => {
    const text = machine(`    m.on(idle, { event() { return go; }, handler: h });`);
    expect(run(text, [chainApi])).toBe(text);
  });

  test("a receiver that is a call, not a name", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
function pick<T>(value: T): T {
  return value;
}
export function part(m: ActorBuilder<[typeof idle], [typeof go], [], [], unknown>) {
  pick(m).on(idle, { event: go, handler: () => ({}) });
}
`;
    expect(run(text, [chainApi])).toBe(text);
  });

  test("a receiver that is a call in expression position", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
function pick<T>(value: T): T {
  return value;
}
export const part = (m: ActorBuilder<[typeof idle], [typeof go], [], [], unknown>) =>
  pick(m).on(idle, { event: go, handler: () => ({}) });
`;
    expect(run(text, [chainApi])).toBe(text);
  });

  test("options that are not an object literal are left for event-key too", () => {
    const text = machine(`    m.on(idle, opts);`);
    expect(run(text, [eventKey])).toBe(text);
  });

  test("a directive over a chain of calls", () => {
    const text = machine(`    // @ts-expect-error
    m.on(idle, { event: go, handler: h }).on(busy, { event: stop, handler: h });`);
    expect(run(text, [chainApi])).toBe(text);
  });

  test("a chain of calls in expression position", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, handler: h }).on(busy, { event: stop, handler: h }),
});
`;
    expect(run(text, [chainApi])).toBe(text);
  });

  test("an unresolved call in expression position", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, opts),
});
`;
    expect(run(text, [chainApi])).toBe(text);
  });

  test("a call in expression position that holds another call", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, handler: () => m.on(busy, { event: stop, handler: h }) }),
});
`;
    expect(squash(run(text, [chainApi]))).toContain(
      "m.on(idle,{event:go,handler:()=>m.state(busy).on(stop,{handler:h})})",
    );
  });
});
