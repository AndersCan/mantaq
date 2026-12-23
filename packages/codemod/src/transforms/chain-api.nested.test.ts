import { describe, expect, test } from "vite-plus/test";
import { HEADER, machine, run, withoutNotes } from "../fixture.ts";
import { chainApi } from "./chain-api.ts";

describe("chain-api on a link that nests another builder call", () => {
  test("leaves a statement-form two-link chain unchanged when a handler nests a builder call", () => {
    const text =
      machine(`    m.on(idle, { event: go, to: [busy], handler: () => ({ state: busy }) })
      .on(busy, { event: stop, to: [done], handler: () => { m.effect(done); return { state: done }; } });`);
    expect(withoutNotes(run(text, [chainApi]))).toBe(text);
  });

  test("leaves a statement-form single-link chain unchanged when its handler nests a builder call", () => {
    const text = machine(
      `    m.on(idle, { event: go, to: [busy], handler: () => { m.effect(done); return { state: busy }; } });`,
    );
    expect(withoutNotes(run(text, [chainApi]))).toBe(text);
  });

  test("leaves a single-link expression-position chain unchanged when its handler nests a builder call", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, to: [done], handler: () => { m.effect(done); return { state: done }; } }),
});
`;
    expect(withoutNotes(run(text, [chainApi]))).toBe(text);
  });

  test("migrates a statement whose note is left above it by an earlier run, once the nested call is gone", () => {
    const nested = machine(
      `    m.on(idle, { event: go, to: [busy], handler: () => { m.effect(done); return { state: busy }; } });`,
    );
    const afterFirstRun = run(nested, [chainApi]);
    const edited = afterFirstRun.replace("m.effect(done); ", "");
    const control = run(
      machine(
        `    m.on(idle, { event: go, to: [busy], handler: () => { return { state: busy }; } });`,
      ),
      [chainApi],
    );
    expect(run(edited, [chainApi])).toBe(control);
  });

  test("drops the note above a directive statement that a later run migrates", () => {
    const nested = machine(
      `    // @ts-expect-error
    m.on(idle, { event: go, to: [busy], handler: () => { m.effect(done); return { state: busy }; } });`,
    );
    const afterFirstRun = run(nested, [chainApi]);
    const edited = afterFirstRun.replace("m.effect(done); ", "");
    const control = run(
      machine(
        `    // @ts-expect-error
    m.on(idle, { event: go, to: [busy], handler: () => { return { state: busy }; } });`,
      ),
      [chainApi],
    );
    expect(run(edited, [chainApi])).toBe(control);
  });
});
