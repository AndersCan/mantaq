import { Actor, state, VirtualClock } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";
import type { VizLiveStep } from "../../schema.ts";
import { expect, test } from "vite-plus/test";
import { withoutEvents } from "../fakes.ts";
import { approve, merge } from "../fixtures/pull-requests.ts";
import { observe, type Observed } from "./observe.ts";

const idle = state("idle")();
const open = state("open")();
const ready = state("ready")();
const merged = state("merged")().final();

function pullRequest(clock: VirtualClock) {
  return Actor({
    clock,
    inputs: [approve, merge],
    states: [open, ready, merged],
    initial: open,
    setup: (m) => {
      m.state(open).on(approve, { to: [ready], handler: () => ({ state: ready }) });
      m.state(ready).on(merge, { to: [merged], handler: () => ({ state: merged }) });
    },
  });
}

test("a child that leaves while its own entry is reported is dropped once, so stop() stops every other part", () => {
  const clock = VirtualClock();
  const prs = withoutEvents(createActorMap(() => pullRequest(clock), { autoReap: true }));
  prs.spawn("a");
  prs.spawn("b");
  const actor = Actor({ clock, inputs: [], states: [idle], initial: idle, setup: () => {} });
  const entries: VizLiveStep[] = [];
  const holder: { observed?: Observed } = {};
  const made = { actor, prs };
  holder.observed = observe(made, {
    hooks: {
      stepTaken: (entry) => {
        entries.push(entry);
        // A consumer that reads where the machine is on each entry, as the live driver does outside a step.
        holder.observed?.where();
      },
      joined: () => {},
      left: () => {},
      outputSent: () => {},
      changed: () => {},
    },
  });
  prs.send("a", approve.create());
  prs.send("a", merge.create());
  holder.observed.stop();
  const before = entries.length;
  prs.send("b", approve.create());
  expect(entries.slice(before)).toEqual([]);
});
