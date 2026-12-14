import { VirtualClock } from "@mantaq/core";
import type { VizDocument, VizWatchMessage } from "@mantaq/viz";
import { VIZ_SCHEMA_VERSION } from "@mantaq/viz";
import { expect, test } from "vite-plus/test";
import { manualDefer } from "../fakes.ts";
import { prOpened, pullRequests } from "../fixtures/pull-requests.ts";
import { watch } from "./watch.ts";

const NONE = JSON.parse("null");

function doc(): VizDocument {
  return {
    schemaVersion: VIZ_SCHEMA_VERSION,
    machines: [
      {
        id: "tracker",
        initial: "watching",
        regions: [],
        maps: ["prs"],
        actors: [],
        states: [],
        events: [],
        outputs: ["counted"],
        partOutputs: {},
        context: [],
        partContext: {},
        edges: [],
        fuzz: NONE,
        runs: [],
      },
    ],
  };
}

test("a connection made during a turn ends up with the machine's state once that turn is sent", () => {
  const { actor, prs } = pullRequests(VirtualClock());
  const later = manualDefer();
  const tracker = { actor, prs };
  const [, watched] = watch({ viz: doc(), machines: { tracker }, defer: later.defer });
  const early: VizWatchMessage[] = [];
  const late: VizWatchMessage[] = [];
  watched?.connect((message) => early.push(message));
  actor.send(prOpened.create({ id: "1" }));
  watched?.connect((message) => late.push(message));
  actor.send(prOpened.create({ id: "2" }));
  later.flush();
  // The late page never hears of pull request 2: it shows one child until some later turn.
  expect({ early: lastKeys(early), late: lastKeys(late) }).toStrictEqual({
    early: ["1", "2"],
    late: ["1", "2"],
  });
});

/** The child keys of the last step message's state. */
function lastKeys(messages: VizWatchMessage[]): string[] {
  let keys: string[] = [];
  for (const message of messages) {
    if (message.kind === "step") keys = message.state.children.map((child) => child.key);
  }
  return keys;
}
