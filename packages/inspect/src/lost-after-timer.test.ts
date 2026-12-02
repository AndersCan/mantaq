// @vitest-environment happy-dom
import { VirtualClock } from "@mantaq/core";
import { serializeViz } from "@mantaq/viz";
import { expect, test } from "vite-plus/test";
import { checkout } from "./fixtures/lost-after-timer.ts";
import { inspect, vizDocument } from "./index.ts";
import { mountDriven } from "./live-page.ts";

const RUN = "checkout sends PAYMENT_TIMED_OUT to payment";

function open(options: { effectMode?: "real" }): HTMLElement {
  const { machine } = inspect({ machine: checkout, fuzz: { seed: 3 } });
  history.replaceState({}, "", "?");
  const root = document.createElement("div");
  document.body.append(root);
  mountDriven(root, {
    source: "test",
    text: serializeViz(vizDocument([machine])),
    run: RUN,
    ...options,
    targets: {
      checkout: () => {
        const clock = VirtualClock();
        const made = checkout.create({ clock });
        return { actor: made.actor, clock, made };
      },
    },
  });
  return root;
}

function rowsOf(root: HTMLElement): string[] {
  return [...root.querySelectorAll("[data-step]")].map((each) =>
    (each.textContent ?? "").replace(/\s+/g, " ").trim(),
  );
}

const LOST = "! checkout sent PAYMENT_TIMED_OUT to payment: lost, nobody took it in charging";

test("a lost message found after a timer: the held page plays the timer's event, then the loss", () => {
  const root = open({});
  expect(rowsOf(root)).toEqual([
    expect.stringContaining("Step 1 of 3: PAY_CLICKED: browsing → waiting"),
    expect.stringContaining("Step 2 of 3: time passed 5000 ms"),
    expect.stringContaining("Step 3 of 3: WAITED_TOO_LONG: waiting → gaveUp"),
  ]);
  expect(root.querySelector("[data-live-dropped]")?.textContent?.trim()).toBe(LOST);
});

test("a page that runs effects plays the timer's event once", () => {
  const root = open({ effectMode: "real" });
  const rows = rowsOf(root);
  expect(rows).toHaveLength(2);
  expect(rows[1]).toContain("time passed 5000 ms");
  expect(rows[1]).toContain("checkout took WAITED_TOO_LONG on its own: waiting → gaveUp");
  expect(root.querySelectorAll("[data-live-dropped]")).toHaveLength(1);
  expect(root.querySelector("[data-live-dropped]")?.textContent?.trim()).toBe(LOST);
});
