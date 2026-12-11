// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { inspectModule, vizDocument } from "../index.ts";
import { deadline } from "../fixtures/machine-values.ts";
import { join } from "node:path";
import { mountDriven } from "./live-page.ts";
import { sendVia } from "./send-via.ts";
import { serializeViz } from "@mantaq/viz";
import { VirtualClock } from "@mantaq/core";

test("a held effect on the live page names its answer and the length the source gives", async () => {
  const inspected = await inspectModule(
    join(import.meta.dirname, "..", "fixtures", "machine-values.ts"),
    {
      load: () => Promise.resolve({ deadline }),
      fuzz: false,
    },
  );
  const root = document.createElement("div");
  document.body.append(root);
  mountDriven(root, {
    source: "test",
    text: serializeViz(vizDocument(inspected.machines)),
    targets: {
      deadline: () => {
        const clock = VirtualClock();
        return { actor: deadline.create({ clock }).actor, clock };
      },
    },
  });
  sendVia(root, "start");
  expect(root.querySelector("[data-waiting]")?.textContent).toBe(
    "deadline waits, not run on this page. Click its answer: expired (after 800 ms).",
  );
  sendVia(root, "expired");
  expect({
    current: root.querySelector(".explore")?.getAttribute("data-current"),
    waiting: root.querySelector("[data-waiting]")?.textContent,
  }).toEqual({ current: "error", waiting: undefined });
  root.remove();
});
