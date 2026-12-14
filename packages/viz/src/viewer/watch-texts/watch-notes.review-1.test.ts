// @vitest-environment happy-dom
import type { VizActorState, VizMachine, VizWatchMessage } from "../../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { edgeOf, machineOf, stateOf } from "../groups/shop-machines.ts";
import { VIZ_SCHEMA_VERSION } from "../../schema.ts";
import { fakeConnection } from "../watch/fake-connection.ts";
import { mountWatch } from "../watch/mount-watch.ts";

function teamMachine(): VizMachine {
  return {
    ...machineOf({
      states: [
        stateOf("working", { initial: true }),
        stateOf("checks.running", { initial: true }),
        stateOf("checks.done", { final: true }),
      ],
      edges: [edgeOf("checks.running", { event: "PASS", to: "checks.done" })],
      regions: ["checks"],
      maps: ["checks"],
    }),
    id: "team",
  };
}

function team(children: VizActorState["children"]): VizWatchMessage {
  return {
    kind: "step",
    machine: "team",
    last: null,
    after: [],
    state: { state: "working", regions: {}, children, context: null, payload: null },
  };
}

describe("followed child gone, then another child followed", () => {
  test("the line about the removed child goes once the reader follows another child", () => {
    const root = document.createElement("div");
    document.body.append(root);
    const fake = fakeConnection("/watch");
    mountWatch(root, { connection: fake.connection, now: () => new Date(0) });
    fake.feed({
      kind: "open",
      viz: { schemaVersion: VIZ_SCHEMA_VERSION, machines: [teamMachine()] },
    });
    const types = { map: "checks", key: "types", state: "checks.running" };
    fake.feed(team([{ map: "checks", key: "lint", state: "checks.running" }, types]));
    root.querySelector<HTMLElement>('li.explore-child[data-child-key="lint"]')?.click();
    fake.feed(team([types]));
    expect(root.querySelector("[data-followed-gone]")?.textContent).toBe(
      "lint, which you followed, is gone; it was last in running.",
    );
    root.querySelector<HTMLElement>('li.explore-child[data-child-key="types"]')?.click();
    expect(root.querySelector("[data-followed-gone]")?.textContent).toBeUndefined();
  });
});
