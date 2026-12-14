// @vitest-environment happy-dom
import type { AnyActor } from "@mantaq/core";
import { Actor, event, state, VirtualClock } from "@mantaq/core";
import { createActorMap } from "@mantaq/sugar";
import type { VizLiveStep } from "@mantaq/viz";
import type { ObservedPart } from "@mantaq/watch";
import { expect, test } from "vite-plus/test";
import { type SessionOptions, watchSession } from "./session.ts";

const prOpened = event("prOpened")<{ id: string }>();
const watching = state("watching")();
const open = state("open")();
const counted = event("counted")();

/** A tracker like the contract test's: each pull request opened spawns a child under its id. */
function tracker(clock: ReturnType<typeof VirtualClock>): AnyActor<unknown> {
  const prs = createActorMap(() =>
    Actor({ clock, inputs: [], states: [open], initial: open, setup: () => {} }),
  );
  return Actor({
    clock,
    inputs: [prOpened],
    outputs: [counted],
    states: [watching],
    initial: watching,
    setup: (machine) => {
      machine.state(watching).on(prOpened, {
        handler: (opened) => {
          prs.spawn(opened.payload.id);
          return { emit: [counted.create()] };
        },
      });
    },
  });
}

/** What the session hears: the root, the log it files into, and a count of changes. */
interface ListenOptions {
  log?: VizLiveStep[];
}

function listen(root: AnyActor<unknown>, options: ListenOptions = {}) {
  const parts: ObservedPart[] = [];
  const tally = { changes: 0 };
  const session: SessionOptions = {
    root,
    log: options.log ?? [],
    record: () => {},
    joined: (_actor, part) => {
      parts.push(part);
    },
    changed: () => {
      tally.changes += 1;
    },
    count: () => 0,
  };
  return { options: session, parts, tally };
}

test("joined: the root is heard as a root part when the session is watched", () => {
  const actor = tracker(VirtualClock());
  const { options, parts } = listen(actor);
  watchSession({}, options);
  expect(parts.map((part) => part.kind)).toStrictEqual(["root"]);
});

test("sent: with an empty log nothing is filed, and changed still calls once", () => {
  const actor = tracker(VirtualClock());
  const { options, tally } = listen(actor, { log: [] });
  watchSession({}, options);
  actor.send(prOpened.create({ id: "a" }));
  expect(tally.changes).toStrictEqual(1);
});

test("removed: each child keeps the since it joined at, apart from other keys", () => {
  const clock = VirtualClock();
  const prs = createActorMap(() =>
    Actor({ clock, inputs: [], states: [open], initial: open, setup: () => {} }),
  );
  const root = Actor({ clock, inputs: [], states: [watching], initial: watching, setup: () => {} });
  let steps = 0;
  const options: SessionOptions = { ...listen(root).options, count: () => steps };
  const session = watchSession({ prs }, options);
  steps = 1;
  prs.spawn("a");
  steps = 2;
  prs.spawn("b");
  steps = 3;
  prs.kill("a");
  expect(session.view().removed).toStrictEqual([
    { map: "prs", key: "a", state: "prs.open", since: 1, until: 3 },
  ]);
});
