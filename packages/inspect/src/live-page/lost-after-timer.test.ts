// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { inspect, vizDocument } from "../index.ts";
import { checkout } from "../fixtures/lost-after-timer.ts";
import { mountDriven } from "./live-page.ts";
import { serializeViz } from "@mantaq/viz";
import { VirtualClock } from "@mantaq/core";

const RUN = "checkout sends PAYMENT_TIMED_OUT to payment";

/** How the page under test runs effects. */
interface OpenOptions {
  effectMode?: "real";
}

function open(options: OpenOptions): HTMLElement {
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

function droppedOf(root: HTMLElement): string[] {
  return [...root.querySelectorAll("[data-live-dropped]")].map((each) =>
    (each.textContent ?? "").trim(),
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
  expect(droppedOf(root)).toEqual([LOST]);
});

test("a page that runs effects plays the timer's event once", () => {
  const root = open({ effectMode: "real" });
  expect(rowsOf(root)).toEqual([
    expect.stringContaining("Step 1 of 2: PAY_CLICKED: browsing → waiting"),
    expect.stringMatching(
      /time passed 5000 ms.*checkout took WAITED_TOO_LONG on its own: waiting → gaveUp/,
    ),
  ]);
  expect(droppedOf(root)).toEqual([LOST]);
});
