import { VirtualClock } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import {
  prApproved,
  prChangesRequested,
  prClosed,
  prMerged,
  prOpened,
  prPushed,
  prTracker,
} from "./pr-tracker.ts";

describe("PR tracker", () => {
  test("each report moves its pull request, and the tracker counts open and merged ones", () => {
    const made = prTracker.create({ clock: VirtualClock() });
    const reports = [
      prOpened.create({ id: "#1" }),
      prOpened.create({ id: "#2" }),
      prOpened.create({ id: "#3" }),
      prChangesRequested.create({ id: "#1" }),
      prPushed.create({ id: "#1" }),
      prApproved.create({ id: "#1" }),
      prPushed.create({ id: "#1" }),
      prApproved.create({ id: "#2" }),
      prMerged.create({ id: "#2" }),
      prMerged.create({ id: "#404" }),
      prClosed.create({ id: "#3" }),
    ];
    const seen: string[] = [];
    for (const report of reports) {
      made.actor.send(report);
      const states = made.prs
        .keys()
        .map((key) => `${key} ${made.prs.snapshot(key)?.path.join(".")}`);
      seen.push(states.join(", "));
    }
    expect({ seen, context: made.actor.snapshot().context }).toEqual({
      seen: [
        "#1 inReview",
        "#1 inReview, #2 inReview",
        "#1 inReview, #2 inReview, #3 inReview",
        "#1 changesRequested, #2 inReview, #3 inReview",
        "#1 inReview, #2 inReview, #3 inReview",
        "#1 approved, #2 inReview, #3 inReview",
        "#1 inReview, #2 inReview, #3 inReview",
        "#1 inReview, #2 approved, #3 inReview",
        "#1 inReview, #3 inReview",
        "#1 inReview, #3 inReview",
        "#1 inReview",
      ],
      context: { open: 1, merged: 1 },
    });
  });
});
