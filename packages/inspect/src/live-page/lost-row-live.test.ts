// @vitest-environment happy-dom
import { VirtualClock } from "@mantaq/core";
import { serializeViz } from "@mantaq/viz";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { cookMachine } from "../../../../apps/docs/src/design/dropped-message.ts";
import { answered, answeredLate } from "../fixtures/reply-in-step.ts";
import { inspect, inspectModule, vizDocument } from "../index.ts";
import { mountDriven } from "./live-page.ts";
import { sendVia } from "./send-via.ts";

const file = join(import.meta.dirname, "../../../../apps/docs/src/design/dropped-message.ts");

test("the design page's lost dish is one row: nobody else is said to have sent it", async () => {
  const inspected = await inspectModule(file, { load: async () => ({ cookMachine }), fuzz: false });
  history.replaceState(null, "", "?");
  const root = document.createElement("div");
  document.body.append(root);
  mountDriven(root, {
    source: "test",
    text: serializeViz(vizDocument(inspected.machines)),
    targets: {
      cook: () => {
        const clock = VirtualClock();
        const made = cookMachine.create();
        return { actor: made.actor, clock, made };
      },
    },
  });
  sendVia(root, "BREAK_STARTED");
  sendVia(root, "DISH_COOKED");
  const step = root.querySelector('[data-step="2"]');
  expect(step?.querySelector("[data-live-dropped]")?.textContent).toBe(
    "! cook sent DISH_READY to waiter: lost, nobody took it in onBreak",
  );
  expect(step?.querySelectorAll("[data-live-sent]")).toHaveLength(0);
});

test("the design gate page quotes the lost row its recorded run shows", async () => {
  const inspected = await inspectModule(file, { load: async () => ({ cookMachine }), fuzz: false });
  history.replaceState(null, "", "?");
  const root = document.createElement("div");
  document.body.append(root);
  mountDriven(root, {
    source: "test",
    text: serializeViz(vizDocument(inspected.machines)),
    run: "A dish cooked while the waiter is on a break is lost",
    targets: {
      cook: () => {
        const clock = VirtualClock();
        const made = cookMachine.create();
        return { actor: made.actor, clock, made };
      },
    },
  });
  const row = root.querySelector("[data-live-after][data-live-dropped]")?.textContent;
  expect(row).toBe("! cook sent DISH_READY to waiter: lost, nobody took it in onBreak");
  const page = readFileSync(
    join(import.meta.dirname, "../../../../apps/docs/src/content/docs/guides/design-gate.mdx"),
    "utf8",
  );
  expect(page).toContain(`\`${row}\``);
});

test("an answer sent while the machine is in its own step is lost only when nobody takes it", () => {
  const rows = [answered, answeredLate].map((machine) => {
    history.replaceState(null, "", "?");
    const root = document.createElement("div");
    document.body.append(root);
    mountDriven(root, {
      source: "test",
      text: serializeViz(vizDocument([inspect({ machine, fuzz: false }).machine])),
      targets: {
        [machine.id]: () => {
          const clock = VirtualClock();
          const made = machine.create({ clock });
          return { actor: made.actor, clock, made };
        },
      },
    });
    sendVia(root, "ASKED");
    const texts = [...root.querySelectorAll("[data-live-after]")].map((row) => row.textContent);
    root.remove();
    return texts.at(-1);
  });
  expect(rows).toEqual([
    "stock sent STOCK_FOUND to answered: checkingStock → offered",
    "! stock sent STOCK_FOUND to answeredLate: lost, nobody took it in checkingStock",
  ]);
});
