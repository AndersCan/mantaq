import { Actor, VirtualClock, event, state } from "@mantaq/core";
import { describe, expect, test } from "vite-plus/test";
import type { AnyActor } from "@mantaq/core";
import type { VizStep } from "@mantaq/viz";
import { answered, answeredClosed, answeredLate } from "../fixtures/reply-in-step.ts";
import { createDriver } from "./drive.ts";
import { execute } from "../fuzz/run.ts";
import type { FuzzTarget } from "../fuzz/run.ts";

const asked: VizStep = { kind: "event", event: "ASKED", payload: null };

function targetOf(machine: typeof answered): FuzzTarget {
  return {
    id: machine.id,
    create: () => {
      const clock = VirtualClock();
      const made = machine.create({ clock });
      return { actor: made.actor, clock, made };
    },
  };
}

function rowsOf(target: FuzzTarget, step: VizStep) {
  const live = createDriver(target, { effectMode: "real" }).step(step);
  return [live.last, ...live.after].map((entry) => [
    entry?.event,
    `${entry?.from} > ${entry?.to}`,
    entry?.message?.sender,
    entry?.message?.dropped,
  ]);
}

const own = ["ASKED", "browsing > checkingStock", undefined, undefined];
const question = ["CHECK_STOCK", "stock.ready > stock.ready", null, null];

describe("a message sent while its receiver is in its own step", () => {
  test("is taken when the receiver gets to it, one entry with the sender", () => {
    expect(rowsOf(targetOf(answered), asked)).toEqual([
      own,
      question,
      ["STOCK_FOUND", "checkingStock > offered", "stock", null],
    ]);
  });

  test("is lost in the state the receiver has moved to, not the one it was sent in", () => {
    expect(rowsOf(targetOf(answeredLate), asked)).toEqual([
      own,
      question,
      ["STOCK_FOUND", "checkingStock > checkingStock", "stock", "noHandler"],
    ]);
  });

  test("is lost when the receiver's step ends in a final state", () => {
    expect(rowsOf(targetOf(answeredClosed), asked)).toEqual([
      ["ASKED", "browsing > closed", undefined, undefined],
      question,
      ["STOCK_FOUND", "closed > closed", "stock", "noHandler"],
    ]);
  });

  test("is one entry when a transition subscriber sends it", () => {
    const go = event("GO")();
    const next = event("NEXT")();
    const idle = state("idle")();
    const middle = state("middle")();
    const last = state("last")();
    const target: FuzzTarget = {
      id: "relay",
      create: () => {
        const clock = VirtualClock();
        const actor: AnyActor<unknown> = Actor({
          inputs: [go, next],
          states: [idle, middle, last],
          initial: idle,
          clock,
          setup: (m) => {
            m.state(idle).on(go, { to: [middle], handler: () => ({ state: middle }) });
            m.state(middle).on(next, { to: [last], handler: () => ({ state: last }) });
          },
        });
        actor.on("transition", {
          fn: ({ to }) => {
            if (to === "middle") actor.send(next.create());
          },
        });
        return { actor, clock };
      },
    };
    expect(rowsOf(target, { kind: "event", event: "GO", payload: null })).toEqual([
      ["GO", "idle > middle", undefined, undefined],
      ["NEXT", "middle > last", null, null],
    ]);
  });
});

describe("fuzzing records a message sent while its receiver is in its own step", () => {
  const question = { from: "browsing", event: "CHECK_STOCK", to: "stock.ready" };

  test("as taken in the state that took it", () => {
    const trace = execute(targetOf(answered), [asked]);
    expect(trace.sends).toEqual([
      question,
      { from: "stock.ready", event: "STOCK_FOUND", to: "checkingStock" },
    ]);
    expect(trace.wires).toContainEqual({
      sender: "stock",
      event: "STOCK_FOUND",
      receiver: "answered",
      taken: true,
    });
  });

  test("as a wire nothing took when the receiver has moved on", () => {
    const trace = execute(targetOf(answeredLate), [asked]);
    expect(trace.sends).toEqual([question]);
    expect(trace.wires).toContainEqual({
      sender: "stock",
      event: "STOCK_FOUND",
      receiver: "answeredLate",
      taken: false,
    });
  });
});
