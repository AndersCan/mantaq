// @vitest-environment happy-dom
import { expect, test, vi } from "vite-plus/test";
import { answer } from "../fixtures/answer.ts";
import { inspect, vizDocument } from "../inspect/inspect.ts";
import { mountDriven } from "./live-page.ts";
import { serializeViz } from "@mantaq/viz";

test("a redraw after a save adds no listener to the document", () => {
  const { machine } = inspect({ machine: answer, fuzz: false });
  const context = {
    source: "viz.json",
    text: serializeViz(vizDocument([machine])),
    targets: {},
  };
  const root = document.createElement("div");
  document.body.append(root);
  const listen = vi.spyOn(document, "addEventListener");
  mountDriven(root, context);
  const first = listen.mock.calls.length;
  mountDriven(root, context);
  expect({ first, both: listen.mock.calls.length }).toEqual({ first: 6, both: 6 });
});
