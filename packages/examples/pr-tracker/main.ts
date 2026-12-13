/**
 * Runs the tracker on real time, fed by a made-up code host, and serves the
 * watch page on http://localhost:8080. Write `viz.json` first:
 * `mantaq-viz pr-tracker/pr-tracker.ts > pr-tracker/viz.json`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Either } from "@mantaq/utils";
import { PAGE_STYLESHEETS, parseViz } from "@mantaq/viz";
import { watch } from "@mantaq/watch";
import {
  prApproved,
  prChangesRequested,
  prClosed,
  prMerged,
  prOpened,
  prPushed,
  prTracker,
} from "./pr-tracker.ts";
import { share, trackerServer } from "./server.ts";

/** What the code host reports, one report every 2 s: which of four pull requests, and what happened to it. */
const REPORTS = [
  { pr: 1, report: prOpened },
  { pr: 2, report: prOpened },
  { pr: 1, report: prApproved },
  { pr: 3, report: prOpened },
  { pr: 2, report: prChangesRequested },
  { pr: 1, report: prMerged },
  { pr: 3, report: prApproved },
  { pr: 2, report: prPushed },
  { pr: 4, report: prOpened },
  { pr: 3, report: prMerged },
  { pr: 2, report: prApproved },
  { pr: 4, report: prClosed },
  { pr: 2, report: prMerged },
];

const PORT = 8080;

function packageText(specifier: string): string {
  return readFileSync(fileURLToPath(import.meta.resolve(specifier)), "utf8");
}

function main(): void {
  const parsed = parseViz(packageText("./viz.json"));
  if (Either.isLeft(parsed)) {
    console.error(`viz.json: ${parsed[0][0]?.message}; write it again with mantaq-viz`);
    process.exitCode = 1;
    return;
  }
  const made = prTracker.create();
  const watched = watch({ viz: parsed[1], machines: { prTracker: made }, share });
  if (Either.isLeft(watched)) {
    console.error(`viz.json: ${watched[0][0]?.message}`);
    process.exitCode = 1;
    return;
  }
  const sheets = PAGE_STYLESHEETS.map(packageText);
  const css = sheets.join("\n");
  const pageJs = packageText("@mantaq/viz/page.js");
  trackerServer({ watched: watched[1], css, pageJs }).listen(PORT, () => {
    console.log(`watching on http://localhost:${PORT}`);
  });
  let tick = 0;
  setInterval(() => {
    const { pr, report } = REPORTS[tick % REPORTS.length];
    const number = 100 + 4 * Math.floor(tick / REPORTS.length) + pr;
    made.actor.send(report.create({ id: `#${number}` }));
    tick += 1;
  }, 2000);
}

main();
