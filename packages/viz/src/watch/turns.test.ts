import { VirtualClock } from "@mantaq/core";
import type { VizJson } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { manualDefer } from "./fakes.ts";
import { approve, prOpened, pullRequests } from "./fixtures/pull-requests.ts";
import type { Made } from "./observe/observe.ts";
import { machineTurns, type StepMessage, type TurnOptions } from "./turns.ts";

const nil: VizJson = JSON.parse("null");

interface Watch {
  made: ReturnType<typeof pullRequests>;
  later: ReturnType<typeof manualDefer>;
  messages: StepMessage[];
  starts: () => number;
  turns: ReturnType<typeof machineTurns>;
}

interface StartWatchOptions {
  duringPass?: (made: Made) => void;
}

function startWatch(overrides: Partial<TurnOptions> = {}, options: StartWatchOptions = {}): Watch {
  const made = pullRequests(VirtualClock());
  const later = manualDefer();
  const messages: StepMessage[] = [];
  let starts = 0;
  const turns = machineTurns(made, {
    machine: "pr",
    defer: later.defer,
    turnSender: () => {
      starts += 1;
      return (message) => {
        messages.push(message);
        options.duringPass?.(made);
      };
    },
    ...overrides,
  });
  return { made, later, messages, starts: () => starts, turns };
}

describe("machineTurns", () => {
  test("a root change and a child change in one synchronous turn send one step message", () => {
    const watch = startWatch();
    watch.made.actor.send(prOpened.create({ id: "a" }));
    watch.later.flush();
    watch.made.prs.send("a", approve.create());
    watch.made.actor.send(prOpened.create({ id: "b" }));
    expect(watch.later.pending()).toBe(1);
    watch.later.flush();
    expect(
      watch.messages.map((message) => [
        message.last?.event,
        message.after.map((step) => step.event),
      ]),
    ).toStrictEqual([
      ["prOpened", []],
      ["prOpened", ["approve"]],
    ]);
  });

  test("a child change alone is the message's last, with nothing after it", () => {
    const watch = startWatch();
    watch.made.actor.send(prOpened.create({ id: "a" }));
    watch.later.flush();
    watch.made.prs.send("a", approve.create());
    watch.later.flush();
    expect(watch.messages.map((message) => [message.last?.event, message.after])).toStrictEqual([
      ["prOpened", []],
      ["approve", []],
    ]);
  });

  test("a child change before the root change makes the root the message's last", () => {
    const watch = startWatch();
    watch.made.actor.send(prOpened.create({ id: "a" }));
    watch.later.flush();
    watch.made.prs.send("a", approve.create());
    watch.made.actor.send(prOpened.create({ id: "b" }));
    watch.later.flush();
    expect(
      watch.messages.map((message) => [message.last?.event, message.last?.actor]),
    ).toStrictEqual([
      ["prOpened", undefined],
      ["prOpened", undefined],
    ]);
  });

  test("a turn with no change sends nothing and defers nothing", () => {
    const watch = startWatch();
    watch.later.flush();
    expect(watch.later.pending()).toBe(0);
    expect(watch.starts()).toBe(0);
    expect(watch.messages).toStrictEqual([]);
  });

  test("a change in a later turn starts a new turn and a new message", () => {
    const watch = startWatch();
    watch.made.actor.send(prOpened.create({ id: "a" }));
    watch.later.flush();
    watch.made.actor.send(prOpened.create({ id: "b" }));
    watch.later.flush();
    expect(watch.starts()).toBe(2);
    expect(watch.messages).toHaveLength(2);
  });

  test("snapshot() reports the state as a step that took nothing and sends nothing", () => {
    const watch = startWatch();
    expect(watch.turns.snapshot()).toStrictEqual({
      kind: "step",
      machine: "pr",
      last: nil,
      after: [],
      state: expect.objectContaining({ context: nil }),
    });
    expect(watch.later.pending()).toBe(0);
    expect(watch.messages).toStrictEqual([]);
  });

  test("with share, the context a share answer sees is the machine's real context", () => {
    const seen: unknown[] = [];
    const watch = startWatch({
      share: (context, at) => {
        if (at.field === "context") seen.push(context);
        return nil;
      },
    });
    watch.made.actor.send(prOpened.create({ id: "a" }));
    watch.later.flush();
    expect(seen).toContainEqual({ open: 1 });
  });

  test("stop() sends nothing for a started turn and nothing after it", () => {
    const watch = startWatch();
    watch.made.actor.send(prOpened.create({ id: "a" }));
    watch.turns.stop();
    watch.later.flush();
    watch.made.actor.send(prOpened.create({ id: "b" }));
    expect(watch.later.pending()).toBe(0);
    watch.later.flush();
    expect(watch.messages).toStrictEqual([]);
  });

  test("stop() called twice does nothing the second time", () => {
    const watch = startWatch();
    watch.turns.stop();
    expect(() => watch.turns.stop()).not.toThrow();
  });

  test("a change made while a message is passed starts no turn", () => {
    let sentInPass = false;
    const watch = startWatch(
      {},
      {
        duringPass: (made) => {
          if (sentInPass) return;
          sentInPass = true;
          made.actor.send(prOpened.create({ id: "b" }));
        },
      },
    );
    watch.made.actor.send(prOpened.create({ id: "a" }));
    watch.later.flush();
    expect(watch.messages).toHaveLength(1);
    expect(watch.later.pending()).toBe(0);
  });

  test("a throw from turnSender still ends the turn, and the next change starts a new one", () => {
    const watch = startWatch({
      turnSender: () => {
        throw new Error("pr start failed");
      },
    });
    watch.made.actor.send(prOpened.create({ id: "a" }));
    expect(() => watch.later.flush()).not.toThrow();
    expect(watch.later.pending()).toBe(0);
    watch.made.actor.send(prOpened.create({ id: "b" }));
    expect(watch.later.pending()).toBe(1);
  });

  test("a throw from the message's function is caught and does not leave the turn open", () => {
    const watch = startWatch({
      turnSender: () => () => {
        throw new Error("pr pass failed");
      },
    });
    watch.made.actor.send(prOpened.create({ id: "a" }));
    expect(() => watch.later.flush()).not.toThrow();
    watch.made.actor.send(prOpened.create({ id: "b" }));
    expect(watch.later.pending()).toBe(1);
  });
});
