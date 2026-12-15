import { describe, expect, test } from "vite-plus/test";
import { HEADER, machine, run } from "../fixture.ts";
import { chainApi } from "./chain-api.ts";

/** The unresolved-target notes in a transform's output. */
function unresolvedMarkers(text: string): string[] {
  return text.match(/\/\* codemod: unresolved[^*]*\*\//g) ?? [];
}

describe("chain-api marks a call it cannot migrate", () => {
  test("marks a statement-form call whose handler nests a builder call as unresolved", () => {
    const text = machine(
      `    m.on(idle, { event: go, to: [busy], handler: () => { m.effect(done); return { state: busy }; } });`,
    );
    expect(unresolvedMarkers(run(text, [chainApi]))).toHaveLength(1);
  });

  test("marks an expression-position call whose handler nests a builder call as unresolved", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [done], handler: () => { m.effect(done); return { state: done }; } }),
});
`;
    expect(unresolvedMarkers(run(text, [chainApi]))).toHaveLength(1);
  });

  test("drops the marker once a second run migrates the call it sat before", () => {
    const text = machine(
      `    m.on(idle, { event: go, to: [busy], handler: () => { m.on(busy, { event: stop, to: [done], handler: () => ({ state: done }) }); return { state: busy }; } });`,
    );
    const once = run(text, [chainApi]);
    expect(unresolvedMarkers(once)).toHaveLength(1);
    const twice = run(once, [chainApi]);
    expect(unresolvedMarkers(twice)).toHaveLength(0);
    expect(twice.match(/m\.on\(/g)).toBeNull();
  }, 30_000);

  test("adds no marker to a statement that is not a builder chain", () => {
    const text = machine(`    console.log(done);`);
    expect(unresolvedMarkers(run(text, [chainApi]))).toHaveLength(0);
  });

  test("adds no marker to a chain whose receiver is not a plain name", () => {
    const text = machine(
      `    (m).on(idle, { event: go, to: [busy], handler: () => { m.effect(done); return { state: busy }; } });`,
    );
    expect(unresolvedMarkers(run(text, [chainApi]))).toHaveLength(0);
  });
});
