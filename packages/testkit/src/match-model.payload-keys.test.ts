import { assertMatchesModel } from "./match-model.ts";
import { Actor, event, state } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";

function putModel() {
  const put = event("put")<{ n: number }>();
  const empty = state("empty")();
  const some = state("some")();
  return Actor({
    inputs: [put],
    states: [empty, some],
    initial: empty,
    setup: (m) => {
      m.state(empty).on(put, {
        to: [empty, some],
        handler: (e) => ({ state: e.payload.n > 0 ? some : empty }),
      });
    },
  });
}

function message(run: () => Promise<void>): Promise<string> {
  return run().then(
    () => "resolved",
    (error: unknown) => (error instanceof Error ? error.message : String(error)),
  );
}

describe("assertMatchesModel payload keys", () => {
  test("a payload keyed by an unknown event is rejected up front", async () => {
    const msg = await message(() =>
      assertMatchesModel({
        model: putModel,
        start: () => ({ n: 0 }),
        events: {
          put: (app, e) => {
            if (app.n === 0) app.n = e.payload.n;
          },
        },
        state: (app) => (app.n > 0 ? "some" : "empty"),
        payloads: {
          put: [{ n: 5 }],
          // @ts-expect-error -- putt is not a model input
          putt: [{ n: 1 }],
        },
      }),
    );
    expect(msg).toBe("assertMatchesModel: payloads.putt is not a model input. Model inputs: put.");
  });
});
