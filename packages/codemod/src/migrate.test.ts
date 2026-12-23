import { join } from "node:path";
import { describe, expect, test } from "vite-plus/test";
import ts from "typescript";
import { HEADER, machine, run, squash } from "./fixture.ts";
import { migrate } from "./migrate.ts";
import type { Transform } from "./edits.ts";
import { chainApi } from "./transforms/chain-api.ts";
import { declareTargets } from "./transforms/declare-targets.ts";
import { eventKey } from "./transforms/event-key.ts";

function declare(text: string): string {
  return run(text, [eventKey, declareTargets]);
}

describe("event-key", () => {
  test("renames eventRef on builder calls", () => {
    const out = run(
      machine(`    m.on(idle, { eventRef: go, handler: () => ({}) });
    m.onAny({ eventRef: stop, handler: () => ({}) });`),
      [eventKey],
    );
    expect(squash(out)).toContain("m.on(idle,{event:go,handler:()=>({})})");
    expect(squash(out)).toContain("m.onAny({event:stop,handler:()=>({})})");
  });

  test("keeps the binding of a shorthand eventRef", () => {
    const out = run(
      machine(`    const eventRef = go;
    m.on(idle, { eventRef, handler: () => ({}) });`),
      [eventKey],
    );
    expect(squash(out)).toContain("{event:eventRef,handler");
  });

  test("sees through type aliases of the builder", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
type Builder = ActorBuilder<[typeof idle], [typeof go], [], [], unknown>;
export function part(m: Builder) {
  m.on(idle, { eventRef: go, handler: () => ({}) });
}
`;
    expect(squash(run(text, [eventKey]))).toContain("{event:go,handler");
  });

  test("leaves unrelated eventRef keys alone", () => {
    const text = `${HEADER}export const config = { on: (x: object) => x };
config.on({ eventRef: go });
`;
    expect(run(text, [eventKey])).toBe(text);
  });
});

describe("declare-targets", () => {
  test("lists the single returned state", () => {
    const out = declare(
      machine(`    m.on(idle, { eventRef: go, handler: () => ({ state: busy }) });`),
    );
    expect(squash(out)).toContain("{event:go,to:[busy],handler");
  });

  test("lists every branch in declaration order", () => {
    const out = declare(
      machine(`    m.on(busy, {
      eventRef: go,
      handler: (_e, { context }) => {
        if (context.get().n > 1) return { state: done };
        return Math.max(1, 2) > 1 ? { state: idle } : {};
      },
    });`).replace("initial: idle,", "initial: idle,\n  context: { n: 0 },"),
    );
    expect(squash(out)).toContain("to:[idle,done]");
  });

  test("reads the nested { state, payload } form", () => {
    const out = declare(
      machine(`    m.on(idle, { eventRef: go, handler: () => ({ state: { state: busy } }) });`),
    );
    expect(squash(out)).toContain("to:[busy]");
  });

  test("follows a handler declared elsewhere", () => {
    const out = declare(
      machine(`    const back = () => ({ state: idle });
    m.on(busy, { eventRef: stop, handler: back });
    m.onAny({ eventRef: go, handler: back });`),
    );
    expect(squash(out)).toContain("m.on(busy,{event:stop,to:[idle],handler:back})");
    expect(squash(out)).toContain("m.onAny({event:go,to:[idle],handler:back})");
  });

  test("resolves states declared in a variable", () => {
    const text = machine(
      `    m.on(idle, { eventRef: go, handler: () => ({ state: done }) });`,
      "all",
    ).replace("export const actor", "const all = [idle, busy, done];\nexport const actor");
    expect(squash(declare(text))).toContain("to:[done]");
  });

  test("reuses returned expressions when no states array is in reach", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
export function part(m: ActorBuilder<[typeof idle, typeof busy], [typeof go], [], [], unknown>) {
  m.on(idle, { eventRef: go, handler: () => ({ state: busy }) });
}
`;
    expect(squash(declare(text))).toContain("to:[busy]");
  });

  test("adds nothing to a handler that only stays", () => {
    const out = declare(machine(`    m.on(idle, { eventRef: go, handler: () => ({}) });`));
    expect(squash(out)).toContain("{event:go,handler");
    expect(out).not.toContain("to:");
  });

  test("is idempotent", () => {
    const once = declare(
      machine(`    m.on(idle, { eventRef: go, handler: () => ({ state: busy }) });`),
    );
    expect(declare(once)).toBe(once);
  });
});

describe("chain-api", () => {
  test("turns on(state, { event }) into state(s).on(event, …)", () => {
    const out = run(machine(`    m.on(idle, { event: go, to: [busy], handler: h });`), [chainApi]);
    expect(squash(out)).toContain("m.state(idle).on(go,{to:[busy],handler:h})");
  });

  test("keeps the binding of a shorthand event", () => {
    const out = run(machine(`    const event = go;\n    m.on(idle, { event, handler: h });`), [
      chainApi,
    ]);
    expect(squash(out)).toContain("m.state(idle).on(event,{handler:h})");
  });

  test("turns onAny({ event }) into any().on(event, …)", () => {
    const out = run(machine(`    m.onAny({ event: stop, handler: h });`), [chainApi]);
    expect(squash(out)).toContain("m.any().on(stop,{handler:h})");
  });

  test("turns effect(state, def) into state(s).effect(def)", () => {
    const out = run(machine(`    m.effect(busy, { name: "work", fn });`), [chainApi]);
    expect(squash(out)).toContain('m.state(busy).effect({name:"work",fn})');
  });

  test("groups adjacent statements on one state, in first-appearance order", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 });
    m.on(busy, { event: go, handler: h2 });
    m.on(idle, { event: stop, handler: h3 });`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "m.state(idle).on(go,{handler:h1}).on(stop,{handler:h3});m.state(busy).on(go,{handler:h2});",
    );
  });

  test("keeps a statement of another kind between two calls apart", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 });
    const count = 1;
    m.on(idle, { event: stop, handler: h2 });`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "m.state(idle).on(go,{handler:h1});constcount=1;m.state(idle).on(stop,{handler:h2});",
    );
  });

  test("keeps a doc comment above its own link", () => {
    const out = run(
      machine(
        `    m.on(idle, { event: go, handler: h1 }).on(idle, { event: stop, handler: h2 }); // two`,
      ),
      [chainApi],
    );
    expect(out).toContain("m.state(idle)\n");
    expect(out).toContain("// two");
    expect(squash(out)).toContain("m.state(idle).on(go,{handler:h1}).on(stop,{handler:h2});");
  });

  test("moves a doc comment written between chained calls onto its link", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 })
      /** second link */
      .on(idle, { event: stop, handler: h2 });`),
      [chainApi],
    );
    expect(out).toMatch(/\/\*\* second link \*\/\n\s+\.on\(stop,/);
  });

  test("puts the doc comment of each statement above its link", () => {
    const out = run(
      machine(`    /** first */
    m.on(idle, { event: go, handler: h1 });`),
      [chainApi],
    );
    expect(out).toMatch(/m\.state\(idle\)\n\s+\/\*\* first \*\/\n\s+\.on\(go,/);
  });

  test("rewrites a call under @ts-expect-error in place and keeps the directive", () => {
    const out = run(
      machine(`    // @ts-expect-error
    m.on(idle, { event: go, handler: h1 });`),
      [chainApi],
    );
    expect(out).toMatch(
      /\/\/ @ts-expect-error\n {4}m\.state\(idle\)\.on\(go, \{ handler: h1 \}\);/,
    );
  });

  test("rewrites a single call in expression position", () => {
    const text = `${HEADER}export const actor = Actor({
  inputs: [go, stop],
  states: [idle, busy, done],
  initial: idle,
  setup: (m) => m.on(idle, { event: go, handler: () => ({}) }),
});
`;
    expect(squash(run(text, [chainApi]))).toContain(
      "setup:(m)=>m.state(idle).on(go,{handler:()=>({})})",
    );
  });

  test("rewrites calls on a builder alias", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
type Builder = ActorBuilder<[typeof idle], [typeof go], [], [], unknown>;
export function part(m: Builder) {
  m.on(idle, { event: go, handler: () => ({}) });
}
`;
    expect(squash(run(text, [chainApi]))).toContain("m.state(idle).on(go,{handler:()=>({})});");
  });

  test("leaves other objects with an on method alone", () => {
    const text = `${HEADER}export const config = { on: (x: object, y: object) => x };
config.on(go, { event: go });
`;
    expect(run(text, [chainApi])).toBe(text);
  });

  test("is idempotent", () => {
    const once = run(machine(`    m.on(idle, { event: go, handler: h1 });`), [chainApi]);
    expect(run(once, [chainApi])).toBe(once);
  });

  test("full pipeline turns an eventRef call into the chain form", () => {
    const once = run(
      machine(`    m.on(idle, { eventRef: go, handler: () => ({ state: busy }) });`),
    );
    expect(squash(once)).toContain("m.state(idle).on(go,{to:[busy],handler:()=>({state:busy})})");
    expect(run(once)).toBe(once);
  });

  test("writes the chain with the statement's indentation and doc comments", () => {
    const out = run(
      machine(`    /**
     * first
     */
    m.on(idle, { event: go, handler: h1 });
    m.on(idle, { event: stop, handler: h2 });`),
      [chainApi],
    );
    expect(out).toBe(
      machine(`    m.state(idle)
      /**
       * first
       */
      .on(go, { handler: h1 })
      .on(stop, { handler: h2 });`),
    );
  });

  test("keeps a same-line comment after a chained call on the link after it", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 }) // after go
      .on(idle, { event: stop, handler: h2 });`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "m.state(idle).on(go,{handler:h1})//aftergo.on(stop,{handler:h2});",
    );
  });

  test("keeps a same-line comment after a statement inside a run", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 }); // why go
    m.on(busy, { event: stop, handler: h2 });`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "m.state(idle).on(go,{handler:h1});m.state(busy)//whygo.on(stop,{handler:h2});",
    );
  });

  test("keeps a comment written after the event value", () => {
    const out = run(machine(`    m.on(idle, { event: go /* the go */, handler: h1 });`), [
      chainApi,
    ]);
    expect(squash(out)).toContain("m.state(idle).on(go,{/*thego*/handler:h1})");
  });

  test("rewrites a call that is the body of an if, else or for", () => {
    const out = run(
      machine(`    if (Number("1") > 0) m.on(idle, { event: go, handler: h1 });
    else m.onAny({ event: stop, handler: h2 });
    for (const at of [busy]) m.effect(at, { name: "work", fn });`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      'if(Number("1")>0)m.state(idle).on(go,{handler:h1});elsem.any().on(stop,{handler:h2});for(constatof[busy])m.state(at).effect({name:"work",fn});',
    );
  });

  test("rewrites calls inside a namespace", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
declare const b: ActorBuilder<[typeof idle], [typeof go], [], [], unknown>;
namespace N {
  b.on(idle, { event: go, handler: () => ({}) });
  b.on(idle, { event: stop, handler: () => ({}) });
}
`;
    expect(squash(run(text, [chainApi]))).toContain(
      "b.state(idle).on(go,{handler:()=>({})}).on(stop,{handler:()=>({})});",
    );
  });

  test("keeps a line comment written after the event value", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, // the go
      handler: h1 });`),
      [chainApi],
    );
    expect(out).toContain("// the go\n");
    expect(squash(out)).toContain("m.state(idle).on(go,{//thegohandler:h1})");
  });

  test("keeps a comment on the line of a statement that comes before a run", () => {
    const out = run(
      machine(`    const count = 1; // before
    m.on(idle, { event: go, handler: h1 });`),
      [chainApi],
    );
    expect(out.match(/\/\/ before/g)).toHaveLength(1);
  });

  test("groups adjacent calls in a switch case and in default", () => {
    const out = run(
      machine(`    switch (Number("1")) {
      case 1:
        m.on(idle, { event: go, handler: h1 });
        m.on(idle, { event: stop, handler: h2 });
        break;
      default:
        m.on(busy, { event: go, handler: h3 });
        m.on(busy, { event: stop, handler: h4 });
    }`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "case1:m.state(idle).on(go,{handler:h1}).on(stop,{handler:h2});break;default:m.state(busy).on(go,{handler:h3}).on(stop,{handler:h4});",
    );
  });

  test("rewrites a call whose handler calls a plain function", () => {
    const out = run(machine(`    m.on(idle, { event: go, handler: makeHandler() });`), [chainApi]);
    expect(squash(out)).toContain("m.state(idle).on(go,{handler:makeHandler()})");
  });

  test("a call of another builder method in a handler does not block the rewrite", () => {
    const out = run(machine(`    m.on(idle, { event: go, handler: () => m.build() });`), [
      chainApi,
    ]);
    expect(squash(out)).toContain("m.state(idle).on(go,{handler:()=>m.build()})");
  });

  test("groups adjacent calls at module level", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
declare const b: ActorBuilder<[typeof idle], [typeof go, typeof stop], [], [], unknown>;
b.on(idle, { event: go, handler: () => ({}) });
b.on(idle, { event: stop, handler: () => ({}) });
`;
    expect(squash(run(text, [chainApi]))).toContain(
      "b.state(idle).on(go,{handler:()=>({})}).on(stop,{handler:()=>({})});",
    );
  });

  test("keeps calls on two builders in one block apart", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
type Builder = ActorBuilder<[typeof idle, typeof busy], [typeof go, typeof stop], [], [], unknown>;
export function two(m: Builder, n: Builder) {
  m.on(idle, { event: go, handler: () => ({}) });
  n.on(busy, { event: stop, handler: () => ({}) });
}
`;
    expect(squash(run(text, [chainApi]))).toContain(
      "m.state(idle).on(go,{handler:()=>({})});n.state(busy).on(stop,{handler:()=>({})});",
    );
  });

  test("keeps a @ts-ignore statement on its own line next to a run", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 });
    // @ts-ignore
    m.on(busy, { event: stop, handler: h2 });`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "m.state(idle).on(go,{handler:h1});//@ts-ignorem.state(busy).on(stop,{handler:h2});",
    );
  });

  test("writes a directive statement without a semicolon with none", () => {
    const out = run(
      machine(`    // @ts-expect-error
    m.on(idle, { event: go, handler: h1 })
    const count = 1;`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "//@ts-expect-errorm.state(idle).on(go,{handler:h1})constcount=1;",
    );
  });

  test("rewrites an effect call in expression position", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
declare const b: ActorBuilder<[typeof idle], [typeof go], [], [], unknown>;
export const part = (m: typeof b) => m.effect(idle, { name: "work", fn: () => {} });
`;
    expect(squash(run(text, [chainApi]))).toContain(
      'm.state(idle).effect({name:"work",fn:()=>{}})',
    );
  });

  test("moves an event written last out of the options", () => {
    const out = run(machine(`    m.on(idle, { handler: h1, event: go });`), [chainApi]);
    expect(squash(out)).toContain("m.state(idle).on(go,{handler:h1});");
  });

  test("rewrites calls in a switch case and default", () => {
    const out = run(
      machine(`    switch (1) {
      case 1:
        m.on(idle, { event: go, handler: h1 });
        break;
      default:
        m.on(busy, { event: stop, handler: h2 });
    }`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "case1:m.state(idle).on(go,{handler:h1});break;default:m.state(busy).on(stop,{handler:h2});",
    );
  });

  test("keeps a directive statement as its own run", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 });
    // @ts-expect-error
    m.on(idle, { event: stop, handler: h2 });
    m.on(idle, { event: go, handler: h3 });`),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "m.state(idle).on(go,{handler:h1});//@ts-expect-errorm.state(idle).on(stop,{handler:h2});m.state(idle).on(go,{handler:h3});",
    );
  });

  test("rewrites a call inside a handler and leaves the outer call as it was", () => {
    const out = run(
      machine(
        `    m.on(idle, { event: go, handler: () => { m.on(busy, { event: stop, handler: h }); return {}; } });`,
      ),
      [chainApi],
    );
    expect(squash(out)).toContain(
      "m.on(idle,{event:go,handler:()=>{m.state(busy).on(stop,{handler:h});return{};}});",
    );
  });

  test("writes no semicolon where the statements had none", () => {
    const out = run(
      machine(`    m.on(idle, { event: go, handler: h1 })
    m.on(idle, { event: stop, handler: h2 })`),
      [chainApi],
    );
    expect(squash(out)).toContain("m.state(idle).on(go,{handler:h1}).on(stop,{handler:h2})}");
  });

  test("rewrites a call on a builder at module level", () => {
    const text = `${HEADER}import type { ActorBuilder } from "@mantaq/core";
declare const b: ActorBuilder<[typeof idle], [typeof go], [], [], unknown>;
b.on(idle, { event: go, handler: () => ({}) });
`;
    expect(squash(run(text, [chainApi]))).toContain("b.state(idle).on(go,{handler:()=>({})});");
  });
});

describe("disk file cache", () => {
  const PROBE = join(import.meta.dirname, "__virtual__", "cache-probe.ts");
  const BUNDLER: ts.CompilerOptions = {
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    target: ts.ScriptTarget.ESNext,
    noEmit: true,
    lib: ["lib.esnext.d.ts"],
    types: [],
  };

  /** Records the lib file that declares `Array` in each program the migration builds. */
  function observe(seen: ts.SourceFile[]): Transform {
    return {
      name: "observe-lib",
      edits(file, checker) {
        const array = checker
          .getSymbolsInScope(file, ts.SymbolFlags.Interface)
          .find((symbol) => symbol.name === "Array");
        const declaration = array?.declarations?.[0];
        if (declaration === undefined) throw new Error("no Array declaration in scope");
        seen.push(declaration.getSourceFile());
        return [];
      },
    };
  }

  function migrateWith(options: ts.CompilerOptions, transforms: readonly Transform[]): void {
    migrate({ files: new Map([[PROBE, "export {};\n"]]), options, transforms });
  }

  test("hands the same parsed lib file to a second program with the same options", () => {
    const seen: ts.SourceFile[] = [];
    migrateWith(BUNDLER, [observe(seen), observe(seen)]);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toBe(seen[0]);
  });

  test("parses a lib file again for another language target", () => {
    const seen: ts.SourceFile[] = [];
    migrateWith(BUNDLER, [observe(seen)]);
    migrateWith({ ...BUNDLER, target: ts.ScriptTarget.ES2020 }, [observe(seen)]);
    expect(seen.map((file) => file.languageVersion)).toEqual([
      ts.ScriptTarget.ESNext,
      ts.ScriptTarget.ES2020,
    ]);
  });
});
