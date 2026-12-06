// @vitest-environment happy-dom
import { expect, test } from "vite-plus/test";
import { machineOf, stateOf } from "./groups/shop-machines.ts";
import { mountViewer } from "./embed.ts";
import { VIZ_SCHEMA_VERSION } from "../schema.ts";

const payment = {
  ...machineOf({ states: [stateOf("idle", { initial: true })], edges: [] }),
  id: "payment",
};

test("a viewer opened with flow shows the trail from Flow, and Flow calls back", () => {
  const root = document.createElement("div");
  document.body.append(root);
  let backs = 0;
  mountViewer(
    root,
    { schemaVersion: VIZ_SCHEMA_VERSION, machines: [payment] },
    { machine: "payment", flow: { order: 2, back: () => (backs += 1) } },
  );
  const labels = [...root.querySelectorAll(".focus-path li")].map((crumb) => crumb.textContent);
  root.querySelector<HTMLButtonElement>(".focus-path button")?.click();
  expect({ labels, backs }).toEqual({ labels: ["Flow", "2 payment"], backs: 1 });
});

test("the trail bar reads Flow, then the machine as the current place", () => {
  const root = document.createElement("div");
  document.body.append(root);
  mountViewer(
    root,
    { schemaVersion: VIZ_SCHEMA_VERSION, machines: [payment] },
    { machine: "payment", flow: { order: 2, back: () => {} } },
  );
  const crumbs = [...root.querySelectorAll(".focus-path li")];
  const [flow, machine] = crumbs;
  expect({
    count: crumbs.length,
    flowIsButton: flow?.querySelector("button") !== null,
    flowText: flow?.textContent,
    machineText: machine?.textContent,
    currentText: root.querySelector('.focus-path [aria-current="location"]')?.textContent,
  }).toEqual({
    count: 2,
    flowIsButton: true,
    flowText: "Flow",
    machineText: "2 payment",
    currentText: "2 payment",
  });
});

test("a viewer opened without flow shows no Flow crumb", () => {
  const root = document.createElement("div");
  document.body.append(root);
  mountViewer(
    root,
    { schemaVersion: VIZ_SCHEMA_VERSION, machines: [payment] },
    { machine: "payment" },
  );
  expect(root.querySelector(".focus-path")).toBeNull();
});
