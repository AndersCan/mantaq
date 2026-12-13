import { describe, expect, test } from "vite-plus/test";
import type { VizDocument, VizWatchMessage } from "../../schema.ts";
import { nextStatus } from "./status-text.ts";
import type { StatusMemory } from "./status-text.ts";

const PULL: VizDocument = JSON.parse(
  `{"schemaVersion":20,"machines":[{"id":"pull","initial":"idle","regions":[],"maps":[],"actors":[],"states":[{"id":"idle"},{"id":"busy"}],"events":[],"outputs":[],"partOutputs":{}}]}`,
);

describe("status line: a machine whose handler threw", () => {
  test("core's __error is no state a diagram lacks, so the line does not say to rebuild viz.json", () => {
    // A throwing handler sends the actor to core's built-in __error (inspect drive.test.ts: live.state "__error").
    const crashed: VizWatchMessage = JSON.parse(
      `{"kind":"step","machine":"pull","last":{"from":"idle","event":"go","to":"__error","outcome":"transition","effects":[],"sent":[],"context":null,"error":"TypeError: boom"},"after":[],"state":{"state":"__error","regions":{},"children":[],"context":null,"payload":null}}`,
    );
    const before: StatusMemory = { status: { kind: "quiet" }, viz: PULL };
    const after = nextStatus(before, { input: crashed, now: () => new Date(0) });
    expect(after.status).toStrictEqual({ kind: "quiet" });
  });
});
