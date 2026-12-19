import { config } from "../config.ts";
import { Either } from "@mantaq/utils";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, onTestFinished, test } from "vite-plus/test";
import { openViz, type VizHarness } from "./harness.ts";

function docs(file: string) {
  return join(import.meta.dirname, "../../../../apps/docs/src/content/docs", file);
}
const checkout = docs("checkout.ts");

// one harness per test, closed in finally
async function withViz<T>(
  file: string,
  machineOrRun: string | ((viz: VizHarness) => Promise<T>),
  maybeRun?: (viz: VizHarness) => Promise<T>,
): Promise<T> {
  const machine = typeof machineOrRun === "string" ? machineOrRun : undefined;
  const run = typeof machineOrRun === "string" ? maybeRun! : machineOrRun;
  const opened = await openViz({ file, machine });
  const viz = Either.getRight(opened);
  if (viz === undefined) {
    throw new Error(String(Either.getLeft(opened)));
  }
  try {
    return await run(viz);
  } finally {
    await viz.close();
  }
}

test("opens the docs checkout and sends events by name", async () => {
  await withViz(checkout, async (viz) => {
    expect(await viz.state()).toBe("basicInfo");
    const first = await viz.send("submitBasicInfo", { email: "ana@example.com", name: "Ana" });
    expect(Either.getRight(first)).toEqual({ state: "shippingAddress", outcome: "transition" });
    const second = await viz.send("submitShipping");
    expect(Either.getRight(second)).toEqual({ state: "payment", outcome: "transition" });
    expect(viz.problems()).toEqual([]);
  });
}, 60_000);

test("says what is offered when an event is not", async () => {
  await withViz(checkout, async (viz) => {
    const result = await viz.send("paymentOk");
    expect(Either.getLeft(result)).toMatch(
      /^no button for paymentOk: checkout is in basicInfo, which offers: /,
    );
  });
}, 60_000);

test.skipIf(!config.fullSweep)(
  "names the field when it has no value box",
  async () => {
    await withViz(checkout, async (viz) => {
      const result = await viz.send("submitBasicInfo", { phone: "1" });
      expect(Either.getLeft(result)).toBe("no value box for phone.");
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "names the machines when the id is wrong",
  async () => {
    const result = await openViz({ file: checkout, machine: "chekout" });
    expect(Either.getLeft(result)).toBe('no machine "chekout" in checkout.ts. Found: checkout.');
  },
  60_000,
);

test("reads findings from the built document", async () => {
  await withViz(docs("checkout-with-bugs.ts"), async (viz) => {
    expect(viz.findings()).toContainEqual(
      expect.objectContaining({ kind: "unreachableState", state: "refunding" }),
    );
  });
}, 60_000);

test.skipIf(!config.fullSweep)(
  "takes a screenshot",
  async () => {
    await withViz(checkout, async (viz) => {
      const bytes = await viz.screenshot();
      expect(Array.from(bytes.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
      const dir = mkdtempSync(join(tmpdir(), "shot-"));
      try {
        const path = join(dir, "a.png");
        await viz.screenshot(path);
        expect(existsSync(path)).toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  },
  60_000,
);

function fixture(file: string) {
  return join(import.meta.dirname, "..", "fixtures", file);
}

test.skipIf(!config.fullSweep)(
  "an event the state does not handle is a Left naming what it offers",
  async () => {
    await withViz(checkout, async (viz) => {
      const result = await viz.send("submitShipping");
      expect(Either.getLeft(result)).toMatch(
        /^no button for submitShipping: checkout is in basicInfo, which offers: /,
      );
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "an event whose guard blocks the arrow is a Left with the reason",
  async () => {
    const meal = join(import.meta.dirname, "../../../../apps/docs/src/tutorial/meal-06.ts");
    await withViz(meal, async (viz) => {
      const result = await viz.send("eat");
      expect(Either.getLeft(result)).toBe("eat is blocked: plates is 0");
      expect(Either.getRight(await viz.send("serve"))?.state).toBe("hungry");
      expect(Either.getRight(await viz.send("eat"))?.state).toBe("full");
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "an empty payload on a machine without value boxes still sends",
  async () => {
    await withViz(fixture("harness-empty.ts"), async (viz) => {
      const result = await viz.send("ping", {});
      expect(Either.getLeft(result)).toBeUndefined();
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "says when an event has no value box for a key",
  async () => {
    await withViz(fixture("harness-empty.ts"), async (viz) => {
      const result = await viz.send("ping", { some: 1 });
      expect(Either.getLeft(result)).toBe("no value box for some.");
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "sets a choice field in the Context tab and sends it",
  async () => {
    await withViz(fixture("fields.ts"), async (viz) => {
      const choice = await viz.send("choose", { validFor: "1h" });
      expect(Either.getRight(choice)).toEqual({ state: "idle", outcome: "stay" });
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "close is idempotent and send after close is a Left",
  async () => {
    const opened = await openViz({ file: checkout });
    const viz = Either.getRight(opened);
    if (viz === undefined) {
      throw new Error(String(Either.getLeft(opened)));
    }
    await viz.close();
    await viz.close();
    expect(Either.getLeft(await viz.send("back"))).toBe("harness is closed");
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "a failed open leaves no temp directory behind",
  async () => {
    const ownTemp = mkdtempSync(join(tmpdir(), "harness-own-temp-"));
    onTestFinished(() => rmSync(ownTemp, { recursive: true, force: true }));
    const result = await openViz({ file: join(ownTemp, "does-not-exist.ts"), tempRoot: ownTemp });
    expect(Either.getLeft(result)).toBe("does-not-exist.ts has no machine the inspector can read.");
    expect(readdirSync(ownTemp)).toEqual([]);
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "a machine that ignores the clock it is given is not live, and the page says why",
  async () => {
    const result = await openViz({ file: fixture("clock-blind.ts"), machine: "clockBlind" });
    expect(Either.getLeft(result)).toBe(
      "clockBlind is not live: create() built its actor on a clock it was not given. Pass the clock create() gets to Actor({ clock }).",
    );
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "collects console errors",
  async () => {
    await withViz(fixture("harness-odd.ts"), async (viz) => {
      await viz.send("noisy");
      expect(viz.problems()).toEqual(["harness-noise"]);
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "an uncaught error in the page lands in problems",
  async () => {
    await withViz(fixture("harness-odd.ts"), async (viz) => {
      await viz.send("crash");
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(viz.problems().join("\n")).toContain("harness-crash");
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "submitPayment waits in submitting with its three reports",
  async () => {
    await withViz(checkout, async (viz) => {
      const state = async (event: string) =>
        Either.getRight(await viz.send(event))?.state ?? `no ${event}`;
      expect(await state("submitBasicInfo")).toBe("shippingAddress");
      expect(await state("submitShipping")).toBe("payment");
      expect(await state("submitPayment")).toBe("submitting");
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(await viz.state()).toBe("submitting");
      expect(await state("paymentFail")).toBe("error");
      expect(await state("back")).toBe("payment");
      expect(await state("submitPayment")).toBe("submitting");
      expect(await state("paymentTimeout")).toBe("error");
      expect(await state("back")).toBe("payment");
      expect(await state("submitPayment")).toBe("submitting");
      expect(await state("paymentOk")).toBe("success");
      expect(viz.problems()).toEqual([]);
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "the planted-bug machine shows six findings",
  async () => {
    await withViz(docs("checkout-with-bugs.ts"), async (viz) => {
      const findings = viz.findings();
      expect(findings).toHaveLength(6);
      expect(findings.map((each) => each.title)).toEqual([
        "back in payment throws",
        'payment was reached with {"address":""}',
        "paymentDeclined is a dead end",
        "refunded can never be reached",
        "refunding can never be reached",
        "cancelOrder is declared but no state handles it",
      ]);
      const text = await viz.text();
      for (const old of [
        "Handler throws",
        "Never-see context reached",
        "Must-see context missed",
        "Event nobody handles",
        "Dead end",
        "Unreachable state",
      ]) {
        expect(text).not.toContain(old);
      }
      expect(viz.problems()).toEqual([]);
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "fills a choice field shown as a row of buttons",
  async () => {
    const answer = join(import.meta.dirname, "..", "fixtures", "answer.ts");
    await withViz(answer, async (viz) => {
      const asked = await viz.send("ask", { code: "c1", album: "Trip" });
      expect(Either.getRight(asked)).toEqual({ state: "waitingForAnswer", outcome: "transition" });
      const answered = await viz.send("answered", { code: "c1", answer: "declined" });
      expect(Either.getRight(answered)).toEqual({ state: "declined", outcome: "transition" });
    });
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "the current state stays inside the box on a phone after every send",
  async () => {
    const opened = await openViz({ file: checkout, viewport: { width: 390, height: 800 } });
    const viz = Either.getRight(opened);
    if (viz === undefined) throw new Error(String(Either.getLeft(opened)));
    const hidden = () =>
      viz.page.evaluate(() => {
        const canvas = document.querySelector<HTMLElement>(".canvas")!;
        const box = canvas.getBoundingClientRect();
        const left = box.left + canvas.clientLeft;
        return [...canvas.querySelectorAll(".graph g.current[data-node-id]")]
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            return rect.left < left - 0.5 || rect.right > left + canvas.clientWidth + 0.5;
          })
          .map((node) => node.getAttribute("data-node-id"));
      });
    try {
      expect(
        await viz.page.evaluate(() => {
          const canvas = document.querySelector<HTMLElement>(".canvas")!;
          return canvas.scrollWidth > canvas.clientWidth;
        }),
      ).toBe(true);
      expect(await hidden()).toEqual([]);
      for (const event of [
        "submitBasicInfo",
        "submitShipping",
        "submitPayment",
        "paymentFail",
        "back",
      ]) {
        await viz.send(event);
        expect(await hidden(), event).toEqual([]);
      }
      await viz.page.goto(viz.page.url());
      await viz.page.waitForSelector(".graph g.current");
      expect(await hidden(), "reload").toEqual([]);
    } finally {
      await viz.close();
    }
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "a pool opens with its waiting box in the box",
  async () => {
    const file = join(import.meta.dirname, "../../../../apps/docs/src/pool/team-inbox.ts");
    const opened = await openViz({
      file,
      machine: "teamInbox",
      viewport: { width: 630, height: 900 },
    });
    const viz = Either.getRight(opened);
    if (viz === undefined) throw new Error(String(Either.getLeft(opened)));
    const hidden = () =>
      viz.page.evaluate(() => {
        const canvas = document.querySelector<HTMLElement>(".canvas")!;
        const box = canvas.getBoundingClientRect();
        const left = box.left + canvas.clientLeft;
        const nodes = [
          ...canvas.querySelectorAll(".graph g.current[data-node-id]"),
          ...canvas.querySelectorAll(".graph g.child-marker[data-marker-key]"),
        ];
        return nodes
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            return rect.left < left - 0.5 || rect.right > left + canvas.clientWidth + 0.5;
          })
          .map((node) => node.getAttribute("data-node-id") ?? node.getAttribute("data-marker-key"));
      });
    try {
      await viz.page.goto(
        viz.page.url() + "&run=" + encodeURIComponent("Four items, three workers"),
      );
      await viz.page.waitForSelector(".graph g.current");
      expect(
        await viz.page.evaluate(() => document.querySelector<HTMLElement>(".canvas")!.clientWidth),
      ).toBeLessThan(805);
      expect(await hidden()).not.toContain("workWaiting");
      expect(await hidden()).toContain("workers.working");
      await viz.send("team.ITEM_ARRIVED", { item: "e" });
      expect(await hidden()).not.toContain("workWaiting");
    } finally {
      await viz.close();
    }
  },
  60_000,
);

test.skipIf(!config.fullSweep)(
  "a pool opens with its workers and the machine's state in a box wide enough for both",
  async () => {
    const file = join(import.meta.dirname, "../../../../apps/docs/src/pool/team-inbox.ts");
    const opened = await openViz({
      file,
      machine: "teamInbox",
      viewport: { width: 1280, height: 900 },
    });
    const viz = Either.getRight(opened);
    if (viz === undefined) throw new Error(String(Either.getLeft(opened)));
    try {
      await viz.page.goto(
        viz.page.url() + "&run=" + encodeURIComponent("Four items, three workers"),
      );
      await viz.page.waitForSelector(".graph g.current");
      const hidden = await viz.page.evaluate(() => {
        const canvas = document.querySelector<HTMLElement>(".canvas")!;
        const left = canvas.getBoundingClientRect().left + canvas.clientLeft;
        return [
          ...canvas.querySelectorAll(".graph g.current[data-node-id]"),
          ...canvas.querySelectorAll(".graph g.child-marker[data-marker-key]"),
        ]
          .filter((node) => {
            const rect = node.getBoundingClientRect();
            return rect.left < left - 0.5 || rect.right > left + canvas.clientWidth + 0.5;
          })
          .map((node) => node.getAttribute("data-node-id") ?? node.getAttribute("data-marker-key"));
      });
      expect(hidden).toEqual([]);
    } finally {
      await viz.close();
    }
  },
  60_000,
);
