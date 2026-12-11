import { describe, expect, test } from "vite-plus/test";
import type { VizMachine, VizState } from "@mantaq/viz";
import { annotateWith } from "./annotate.ts";
import { Either } from "@mantaq/utils";
import { scopeOf } from "@mantaq/viz";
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

/** The warnings that annotating the checkout machine with these state ids and `@group` tags gives. */
function warningsFor(ids: string[], tags: Record<string, string>): string[] {
  const regions = [...new Set(ids.map(scopeOf))].filter((scope) => scope !== "");
  const checkout: VizMachine = {
    id: "checkout",
    initial: null,
    regions,
    maps: [],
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
    stateGroups: new Map(Object.entries(tags)),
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

describe("a @group tag that is refused says why", () => {
  test("a dotted group name names the state, the group and the rule", () => {
    expect(warningsFor(["idle"], { idle: "a.b" })).toEqual([
      'state idle: @group "a.b" not drawn: group name "a.b" contains "."',
    ]);
  });

  test("a tagged state name in two regions warns once per tagged state", () => {
    expect(warningsFor(["left.idle", "right.idle"], { idle: "waiting" })).toEqual([
      'state left.idle: @group "waiting" not drawn: the name idle is used in several regions',
      'state right.idle: @group "waiting" not drawn: the name idle is used in several regions',
    ]);
  });

  test("a group split across the root and a region warns for each dropped state", () => {
    expect(warningsFor(["idle", "upload.busy"], { idle: "waiting", busy: "waiting" })).toEqual([
      'state idle: @group "waiting" not drawn: the group has states in several regions',
      'state upload.busy: @group "waiting" not drawn: the group has states in several regions',
    ]);
  });

  test("a valid group warns nothing", () => {
    expect(
      warningsFor(["upload.busy", "upload.idle"], { busy: "waiting", idle: "waiting" }),
    ).toEqual([]);
  });
});
