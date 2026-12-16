import { Actor, event, state, VirtualClock } from "@mantaq/core";
import type { VizJson } from "../schema.ts";
import { describe, expect, test } from "vite-plus/test";
import { manualDefer } from "./fakes.ts";
import { ERROR_NOT_SHARED, type Share } from "./share.ts";
import { machineTurns, type StepMessage } from "./turns.ts";

const approved = event("approved")();
const finish = event("finish")();
const boom = event("boom")();
const finished = event("finished")();
const open = state("open")();
const ready = state("ready")();
const done = state("done")();

const nil: VizJson = JSON.parse("null");

function prActor(clock: VirtualClock) {
  return Actor({
    clock,
    inputs: [approved, finish, boom],
    outputs: [finished],
    states: [open, ready, done],
    initial: open,
    setup: (machine) => {
      machine.state(open).on(approved, { to: [ready], handler: () => ({ state: ready }) });
      machine.state(ready).on(finish, {
        to: [done],
        handler: () => ({ state: done, emit: [finished.create()] }),
      });
      machine.state(ready).on(boom, {
        to: [ready],
        handler: () => {
          JSON.parse("{");
        },
      });
    },
  });
}

interface HarnessOptions {
  share?: Share;
  throwOnPass?: boolean;
  throwOnStart?: boolean;
  onPass?: () => void;
  beforeCall?: (actor: ReturnType<typeof prActor>) => void;
}

function startWatch(options: HarnessOptions) {
  const clock = VirtualClock();
  const actor = prActor(clock);
  if (options.beforeCall) options.beforeCall(actor);
  const later = manualDefer();
  const counts = { starts: 0, defers: 0 };
  const messages: StepMessage[] = [];
  const turns = machineTurns(
    { actor },
    {
      machine: "pr",
      share: options.share,
      defer: (run) => {
        counts.defers += 1;
        later.defer(run);
      },
      turnSender: () => {
        counts.starts += 1;
        if (options.throwOnStart) JSON.parse("{");
        return (message) => {
          messages.push(message);
          if (options.onPass) options.onPass();
          if (options.throwOnPass) JSON.parse("{");
        };
      },
    },
  );
  return { actor, later, counts, messages, turns };
}

const openState = { state: "open", regions: {}, children: [], context: nil, payload: nil };
const readyState = { state: "ready", regions: {}, children: [], context: nil, payload: nil };
const doneState = { state: "done", regions: {}, children: [], context: nil, payload: nil };

const approvedEntry = {
  from: "open",
  event: "approved",
  to: "ready",
  outcome: "transition",
  effects: [],
  sent: [],
  context: nil,
  error: nil,
};
const finishEntry = {
  from: "ready",
  event: "finish",
  to: "done",
  outcome: "transition",
  effects: [],
  sent: ["finished"],
  context: nil,
  error: nil,
};

describe("machineTurns contract", () => {
  test("observes at the call: a transition made before the call starts no turn, and the hooks of the call start none", () => {
    const watch = startWatch({
      beforeCall: (actor) => {
        actor.send(approved.create());
      },
    });
    watch.later.flush();
    expect({
      starts: watch.counts.starts,
      pending: watch.later.pending(),
      messages: watch.messages,
    }).toEqual({
      starts: 0,
      pending: 0,
      messages: [],
    });
  });

  test("two transitions before the deferred run are one turn: the first is last, the second is after, state is read as the message is built", () => {
    const watch = startWatch({});
    watch.actor.send(approved.create());
    watch.actor.send(finish.create());
    const queued = {
      starts: watch.counts.starts,
      defers: watch.counts.defers,
      pending: watch.later.pending(),
    };
    watch.later.flush();
    expect({ queued, messages: watch.messages }).toEqual({
      queued: { starts: 1, defers: 1, pending: 1 },
      messages: [
        {
          kind: "step",
          machine: "pr",
          last: approvedEntry,
          after: [finishEntry],
          state: doneState,
        },
      ],
    });
  });

  test("a turn ends at its deferred run: the next transition starts a new turn with its own function", () => {
    const watch = startWatch({});
    watch.actor.send(approved.create());
    watch.later.flush();
    watch.actor.send(finish.create());
    watch.later.flush();
    expect({
      starts: watch.counts.starts,
      defers: watch.counts.defers,
      messages: watch.messages,
    }).toEqual({
      starts: 2,
      defers: 2,
      messages: [
        { kind: "step", machine: "pr", last: approvedEntry, after: [], state: readyState },
        { kind: "step", machine: "pr", last: finishEntry, after: [], state: doneState },
      ],
    });
  });

  test("the message has keys in the order kind, machine, last, after, state", () => {
    const watch = startWatch({});
    watch.actor.send(approved.create());
    watch.later.flush();
    const [message] = watch.messages;
    expect(Object.keys(message ?? {})).toEqual(["kind", "machine", "last", "after", "state"]);
  });

  test("with share, the entries and the state carry share's answers for context and payload", () => {
    const watch = startWatch({
      share: (_value, at) => {
        if (at.field === "error") return "hidden";
        if (at.field === "context") return { shared: "context" };
        return "shared payload";
      },
    });
    watch.actor.send(approved.create());
    watch.actor.send(finish.create());
    watch.later.flush();
    const shared = { shared: "context" };
    expect(watch.messages).toEqual([
      {
        kind: "step",
        machine: "pr",
        last: { ...approvedEntry, context: shared },
        after: [{ ...finishEntry, context: shared }],
        state: {
          state: "done",
          regions: {},
          children: [],
          context: shared,
          payload: "shared payload",
        },
      },
    ]);
  });

  test("a handler error goes through share as the error text", () => {
    const watch = startWatch({ share: (_value, at) => (at.field === "error" ? "hidden" : null) });
    watch.actor.send(approved.create());
    watch.later.flush();
    watch.actor.send(boom.create());
    watch.later.flush();
    expect({ error: watch.messages[1]?.last?.error }).toEqual({ error: "hidden" });
  });

  test("a handler error with no share is ERROR_NOT_SHARED", () => {
    const watch = startWatch({});
    watch.actor.send(approved.create());
    watch.later.flush();
    watch.actor.send(boom.create());
    watch.later.flush();
    expect({ error: watch.messages[1]?.last?.error }).toEqual({ error: ERROR_NOT_SHARED });
  });

  test("a share answer for an error that is not a string is ERROR_NOT_SHARED", () => {
    const watch = startWatch({ share: (_value, at) => (at.field === "error" ? 42 : null) });
    watch.actor.send(approved.create());
    watch.later.flush();
    watch.actor.send(boom.create());
    watch.later.flush();
    expect({ error: watch.messages[1]?.last?.error }).toEqual({ error: ERROR_NOT_SHARED });
  });

  test("a share that throws for an error counts as null, so the error is ERROR_NOT_SHARED", () => {
    const watch = startWatch({
      share: (_value, at) => {
        if (at.field === "error") JSON.parse("{");
        return null;
      },
    });
    watch.actor.send(approved.create());
    watch.later.flush();
    watch.actor.send(boom.create());
    watch.later.flush();
    expect({ error: watch.messages[1]?.last?.error }).toEqual({ error: ERROR_NOT_SHARED });
  });

  test("nothing thrown while passing the message goes out of the deferred run, and the next turn still runs", () => {
    const watch = startWatch({ throwOnPass: true });
    watch.actor.send(approved.create());
    function flushFirst() {
      watch.later.flush();
    }
    expect(flushFirst).not.toThrow();
    watch.actor.send(finish.create());
    expect(() => watch.later.flush()).not.toThrow();
    expect({
      starts: watch.counts.starts,
      lasts: watch.messages.map((message) => message.last),
    }).toEqual({
      starts: 2,
      lasts: [approvedEntry, finishEntry],
    });
  });

  test("now() gives the current state with last null and after [], starts no turn and sends nothing", () => {
    const watch = startWatch({});
    const now = watch.turns.snapshot();
    watch.later.flush();
    expect({
      now,
      starts: watch.counts.starts,
      pending: watch.later.pending(),
      messages: watch.messages,
    }).toEqual({
      now: { kind: "step", machine: "pr", last: nil, after: [], state: openState },
      starts: 0,
      pending: 0,
      messages: [],
    });
  });

  test("now() leaves a started turn as it is: the turn still sends its own message", () => {
    const watch = startWatch({});
    watch.actor.send(approved.create());
    const now = watch.turns.snapshot();
    watch.later.flush();
    expect({ now, starts: watch.counts.starts, messages: watch.messages }).toEqual({
      now: { kind: "step", machine: "pr", last: nil, after: [], state: readyState },
      starts: 1,
      messages: [
        { kind: "step", machine: "pr", last: approvedEntry, after: [], state: readyState },
      ],
    });
  });

  test("stop() sends nothing for a started turn, no message goes after it, and a second stop does nothing", () => {
    const watch = startWatch({});
    watch.actor.send(approved.create());
    watch.turns.stop();
    watch.turns.stop();
    watch.later.flush();
    watch.actor.send(finish.create());
    watch.later.flush();
    expect({ starts: watch.counts.starts, messages: watch.messages }).toEqual({
      starts: 1,
      messages: [],
    });
  });

  test("a throw from turnSender is caught: neither the transition nor the deferred run lets it out, and no message is sent", () => {
    const watch = startWatch({ throwOnStart: true });
    expect(() => watch.actor.send(approved.create())).not.toThrow();
    expect(() => watch.later.flush()).not.toThrow();
    expect({ starts: watch.counts.starts, messages: watch.messages }).toEqual({
      starts: 1,
      messages: [],
    });
  });

  test("stop() during a turn's message: that message completes, and nothing is sent after it", () => {
    const watch = startWatch({
      onPass: () => {
        watch.turns.stop();
      },
    });
    watch.actor.send(approved.create());
    watch.later.flush();
    watch.actor.send(finish.create());
    watch.later.flush();
    expect({ starts: watch.counts.starts, messages: watch.messages }).toEqual({
      starts: 1,
      messages: [
        { kind: "step", machine: "pr", last: approvedEntry, after: [], state: readyState },
      ],
    });
  });
});
