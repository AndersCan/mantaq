/**
 * Entry of the page `@mantaq/inspect/vite` serves. Redraws when the dev
 * server reports a change, and when the machine code itself hot-updates.
 */
import { PAGE_ROOT_ID, PAGE_SOURCE, UPDATE_EVENT } from "@mantaq/viz";
import { previewed, targets } from "virtual:mantaq/targets";
import { mountLiveDriven, takeTargets } from "./live-page.ts";
import type { LiveTargets } from "./live-page.ts";

const root = document.getElementById(PAGE_ROOT_ID);
const source = root?.getAttribute(PAGE_SOURCE.viz) ?? undefined;
const current: { targets: LiveTargets; previewed: ReadonlyArray<string> } = {
  targets,
  previewed,
};

if (root && source !== undefined) {
  const preview =
    import.meta.hot === undefined
      ? undefined
      : new URL("preview", new URL(source, location.href)).pathname;
  const draw = () => {
    void mountLiveDriven(root, {
      source,
      targets: current.targets,
      ...(preview === undefined ? {} : { preview: { path: preview, machines: current.previewed } }),
    });
  };
  draw();
  import.meta.hot?.on(UPDATE_EVENT, draw);
  import.meta.hot?.accept("virtual:mantaq/targets", (module) => {
    if (module !== undefined) Object.assign(current, takeTargets(module));
    draw();
  });
}
