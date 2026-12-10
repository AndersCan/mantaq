// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from "vite-plus/test";

const mountDriven = vi.hoisted(() => vi.fn());
vi.mock("../live-page/live-page.ts", () => ({ mountDriven }));
vi.mock("@mantaq/viz/viewer.css", () => ({}));

function machineRoot(data: Record<string, string>): void {
  const root = document.createElement("div");
  root.className = "mantaq-machine";
  for (const [key, value] of Object.entries(data)) root.dataset[key] = value;
  document.body.append(root);
}

describe("astro client", () => {
  beforeEach(() => {
    vi.resetModules();
    mountDriven.mockClear();
  });
  afterEach(() => {
    document.body.replaceChildren();
  });

  test("passes data-mantaq-routes to the viewer", async () => {
    const routes = { m: { openAlbum: [{ to: "router", event: "NAVIGATED", at: "a.ts:1" }] } };
    machineRoot({ mantaqViz: "{}", mantaqRoutes: JSON.stringify(routes) });
    await import("./client.ts");
    expect(mountDriven).toHaveBeenCalledTimes(1);
    expect(mountDriven.mock.calls[0]?.[1]).toMatchObject({ routes, text: "{}" });
  });

  test("without data-mantaq-routes the viewer gets no routes", async () => {
    machineRoot({ mantaqViz: "{}" });
    await import("./client.ts");
    expect(mountDriven).toHaveBeenCalledTimes(1);
    expect(mountDriven.mock.calls[0]?.[1]).not.toHaveProperty("routes");
  });

  test("data-mantaq-effects=run runs the diagram's effects", async () => {
    machineRoot({ mantaqViz: "{}", mantaqEffects: "run" });
    await import("./client.ts");
    expect(mountDriven.mock.calls[0]?.[1]).toMatchObject({ effectMode: "real" });
  });

  test("without data-mantaq-effects effects stay held", async () => {
    machineRoot({ mantaqViz: "{}" });
    await import("./client.ts");
    expect(mountDriven.mock.calls[0]?.[1]).toMatchObject({ effectMode: "held" });
  });

  test("data-mantaq-run opens the diagram on that run", async () => {
    machineRoot({ mantaqViz: "{}", mantaqRun: "a saved name" });
    await import("./client.ts");
    expect(mountDriven.mock.calls[0]?.[1]).toMatchObject({ run: "a saved name" });
  });

  test("without data-mantaq-run no run is passed", async () => {
    machineRoot({ mantaqViz: "{}" });
    await import("./client.ts");
    expect(mountDriven.mock.calls[0]?.[1]).not.toHaveProperty("run");
  });

  test("data-mantaq-diagram-only opens with only the diagram", async () => {
    machineRoot({ mantaqViz: "{}", mantaqDiagramOnly: "" });
    await import("./client.ts");
    expect(mountDriven.mock.calls[0]?.[1]).toMatchObject({ diagramOnly: true });
  });

  test("without data-mantaq-diagram-only the controls show", async () => {
    machineRoot({ mantaqViz: "{}" });
    await import("./client.ts");
    expect(mountDriven.mock.calls[0]?.[1]).toMatchObject({ diagramOnly: false });
  });
});
