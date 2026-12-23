import { describe, expect, test } from "vite-plus/test";
import { loadSource, locationOf } from "./program.ts";
import { Either } from "@mantaq/utils";
import { EXAMPLE_ROOT } from "../inspect/examples.ts";
import { explainRegistration } from "./handler.ts";
import { join } from "node:path";

const FIXTURE = join(EXAMPLE_ROOT, "packages/inspect/src/fixtures/chain.ts");

function read() {
  return Either.getRight(loadSource({ file: FIXTURE, root: EXAMPLE_ROOT }));
}

describe("chain reader", () => {
  test("each link registers its own state and event, with its doc and its own .on line", () => {
    const registrations = (read()?.registrations ?? []).map((each) => ({
      kind: each.kind,
      state: each.state ?? undefined,
      event: each.event,
      doc: each.doc ?? undefined,
      line: locationOf(each.at, EXAMPLE_ROOT).line,
    }));
    expect(registrations).toEqual([
      { kind: "on", state: "a", event: "GO", doc: "Goes on to b.", line: 16 },
      { kind: "on", state: "a", event: "STOP", doc: "Stops and stays.", line: 18 },
      { kind: "on", state: "b", event: "GO", doc: "Back to a from b.", line: 23 },
      { kind: "on", state: "b", event: "STOP", doc: undefined, line: 24 },
      { kind: "onAny", state: undefined, event: "STOP", doc: "Any state: halt.", line: 31 },
      { kind: "on", state: "a", event: "STOP", doc: undefined, line: 32 },
    ]);
  });

  test("a link whose options have no plain handler property is explained by its own link text, four lines at most", () => {
    const loaded = read();
    const link = loaded?.registrations.find((each) => each.state === "b" && each.event === "STOP");
    expect(link && loaded && explainRegistration(link, loaded)).toEqual({
      status: "not_analyzed",
      location: expect.objectContaining({ line: 24 }),
      reason: "handler is not a plain property",
      snippet:
        "on(halt, {\n        ...stay,\n        to: [a],\n        // the spread has the handler",
    });
  });

  test("an effect link's doc is kept for its state; the effect registers no handler", () => {
    expect(read()?.effectDocs.get("a")).toEqual(["Works while a runs."]);
  });

  test('a call on a variable, such as observer.on("transition", ...), is not a registration', () => {
    const events = (read()?.registrations ?? []).map((each) => each.event);
    expect(events).toEqual(["GO", "STOP", "GO", "STOP", "STOP", "STOP"]);
  });
});
