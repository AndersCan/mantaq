import { describe, expect, test } from "vite-plus/test";
import { machine, run, squash } from "./fixture.ts";
import { chainApi } from "./transforms/chain-api.ts";

describe("chain-api on an old chain that starts with onAny or effect", () => {
  test("an old chain starting with onAny migrates every link", () => {
    const out = run(
      machine(`    m.onAny({ event: stop, handler: h1 }).on(idle, { event: go, handler: h2 });`),
      [chainApi],
    );
    expect(squash(out).split("setup:(m)=>{")[1]).toBe(
      "m.any().on(stop,{handler:h1});m.state(idle).on(go,{handler:h2});},});",
    );
  });

  test("an old chain starting with effect migrates every link", () => {
    const out = run(
      machine(
        `    m.effect(idle, { name: "w", fn: () => undefined }).on(idle, { event: go, handler: h2 });`,
      ),
      [chainApi],
    );
    expect(squash(out).split("setup:(m)=>{")[1]).toBe(
      'm.state(idle).effect({name:"w",fn:()=>undefined}).on(go,{handler:h2});},});',
    );
  });
});
