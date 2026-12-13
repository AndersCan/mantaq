import { expect, test } from "vite-plus/test";
import type { VizMachine, VizState } from "@mantaq/viz";
import { annotateWith } from "./annotate.ts";
import { Either } from "@mantaq/utils";
import type { SourceDocs } from "./annotate.ts";

const SOURCE = { file: "/shop/src/checkout.ts", root: "/shop" };

function stateOf(id: string): VizState {
  const cut = id.lastIndexOf(".");
  return {
    id,
    label: id.slice(cut + 1),
    region: cut === -1 ? null : id.slice(0, cut),
    initial: false,
    final: false,
    effects: [],
    coverage: null,
    tested: null,
    doc: null,
  };
}

interface WarningsForOptions {
  regions: string[];
  maps: string[];
  tags: Record<string, string>;
}

/** The warnings that annotating a checkout machine with these states, maps and `@group` tags gives. */
function warningsFor(ids: string[], options: WarningsForOptions): string[] {
  const checkout: VizMachine = {
    id: "checkout",
    initial: null,
    regions: options.regions,
    maps: options.maps,
    actors: [],
    states: ids.map(stateOf),
    events: [],
    outputs: [],
    partOutputs: {},
    partContext: {},
    context: null,
    edges: [],
    fuzz: null,
    runs: [],
  };
  const analysis: SourceDocs = {
    sites: [],
    stateDocs: new Map(),
    stateGroups: new Map(Object.entries(options.tags)),
    eventDocs: new Map(),
    effectDocs: new Map(),
    effectTimeouts: new Map(),
    eventPayloads: new Map(),
    elsewhere: [],
  };
  const warnings: string[] = [];
  annotateWith(checkout, {
    analysis: Either.right(analysis),
    source: SOURCE,
    warn: (message) => warnings.push(message),
  });
  return warnings;
}

test("a tag on a map state warns when no other state has its name", () => {
  expect(
    warningsFor(["m.waiting"], { regions: [], maps: ["m"], tags: { waiting: "pay" } }),
  ).toEqual([
    'state m.waiting: @group "pay" not drawn: the states of an actor map cannot be in a group',
  ]);
});

test("a tag on a map state with a same-name root state warns nothing", () => {
  expect(
    warningsFor(["waiting", "m.waiting"], { regions: [], maps: ["m"], tags: { waiting: "pay" } }),
  ).toEqual([]);
});

test("a tag on a map state with a same-name region state warns nothing", () => {
  expect(
    warningsFor(["upload.waiting", "m.waiting"], {
      regions: ["upload"],
      maps: ["m"],
      tags: { waiting: "pay" },
    }),
  ).toEqual([]);
});
