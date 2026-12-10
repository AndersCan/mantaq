import "@mantaq/viz/viewer.css";
import { mountDriven } from "../live-page/live-page.ts";
import { targets } from "virtual:mantaq/targets";

for (const root of document.querySelectorAll<HTMLElement>(".mantaq-machine")) {
  const text = root.dataset["mantaqViz"];
  if (text !== undefined) {
    const raw = root.dataset["mantaqRoutes"];
    const src = root.dataset["mantaqSrc"];
    const run = root.dataset["mantaqRun"];
    mountDriven(root, {
      source: src ?? "machine",
      text,
      targets,
      effectMode: root.dataset["mantaqEffects"] === "run" ? "real" : "held",
      diagramOnly: root.dataset["mantaqDiagramOnly"] !== undefined,
      ...(run === undefined ? {} : { run }),
      ...(raw === undefined ? {} : { routes: JSON.parse(raw) }),
    });
  }
}
