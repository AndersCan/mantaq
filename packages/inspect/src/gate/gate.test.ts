import { Actor, event, state, machine as asMachine } from "@mantaq/core";
import { deadline, sleeper } from "../fixtures/machine-values.ts";
import { describe, expect, test } from "vite-plus/test";
import { designErrors, expectNoDesignErrors, unreachableStates } from "./gate.ts";
import { join, relative } from "node:path";
import { onOutput, withTimeout } from "@mantaq/sugar";
import { checkout as checkoutMachine } from "../fixtures/lost-message.ts";
import type { Clock } from "@mantaq/core";
import { documented } from "../fixtures/documented.ts";
import { door as doorMachine } from "../fixtures/factories.ts";
import { droppedMessage } from "../fixtures/dropped-message.ts";
import { inspect } from "../inspect/inspect.ts";
import { throwing as throwingMachine } from "../fixtures/throwing.ts";
import { vagueNames } from "../fixtures/vague-names.ts";

const picks = { pick: [{ side: "a" as const }, { side: "b" as const }] };
const FIXTURES = join(import.meta.dirname, "..", "fixtures");

const idle = state("idle")();
const running = state("running")();
const orphan = state("orphan")();
const go = event("go")();

function createOrphanActor(clock: Clock) {
  return Actor({
    clock,
    inputs: [go],
    states: [idle, running, orphan],
    initial: idle,
    setup: (m) => {
      m.state(idle).on(go, { to: [running], handler: () => ({ state: running }) });
    },
  });
}

describe("expectNoDesignErrors", () => {
  test("takes a machine(...) value, timed or not", () => {
    expect(() =>
      expectNoDesignErrors({ machine: deadline, fuzz: { iterations: 100 } }),
    ).not.toThrow();
    expect(() =>
      expectNoDesignErrors({ machine: sleeper, fuzz: { iterations: 100 } }),
    ).not.toThrow();
  });

  test("passes for a machine without design errors", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: doorMachine,
        payloads: { open: [{ by: "key" }, { by: "code" }] },
        fuzz: { iterations: 100 },
      }),
    ).not.toThrow();
  });

  test("stops on an event fuzzing sent without the payload the handler reads", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: doorMachine,
        fuzz: { iterations: 100 },
      }),
    ).toThrow(
      "door: fuzzing had no payload for 1 event the machine reads, so this check proves nothing yet:\n  - open: read by\nPass `source` (payloads from the event types) or `payloads: { open: [...] }` with a real payload for each case.",
    );
  });

  test("fails on a handler that throws under fuzzing", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: throwingMachine,
        payloads: picks,
      }),
    ).toThrow(/^throwing has 1 design error:\n {2}- pick in idle throws/);
  });

  test("an empty payload that breaks the handler is the refusal first, then the error", () => {
    expect(() => expectNoDesignErrors({ machine: throwingMachine })).toThrow(
      /^throwing: fuzzing had no payload for 1 event the machine reads[^]*- pick: read side\n[^\n]*payloads: \{ pick: \[\.\.\.\] \}[^\n]*\n\nthrowing has 1 design error:\n {2}- pick in idle throws/,
    );
  });

  test("fails on a declared state no path leads to", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: asMachine("orphan", {
          create: ({ clock }) => ({ actor: createOrphanActor(clock) }),
        }),
        fuzz: false,
      }),
    ).toThrow(/orphan can never be reached\. No transition leads into orphan\./);
  });

  test("lists only states with no path from the initial state", () => {
    const { machine } = inspect({
      machine: asMachine("orphan", {
        create: ({ clock }) => ({ actor: createOrphanActor(clock) }),
      }),
      fuzz: false,
    });
    expect(unreachableStates(machine)).toEqual(["orphan"]);
  });

  test("an undetermined edge leaves reachability unproven, so nothing is reported", () => {
    const { machine } = inspect({
      machine: asMachine("orphan", {
        create: ({ clock }) => ({ actor: createOrphanActor(clock) }),
      }),
      fuzz: false,
    });
    const edges = machine.edges.map((edge) => (edge.event === "go" ? { ...edge, to: null } : edge));
    expect(unreachableStates({ ...machine, edges })).toEqual([]);
  });
});

describe("names", () => {
  const source = { file: join(FIXTURES, "vague-names.ts"), root: FIXTURES };
  const vagueErrors = [
    "vagueNames has 3 design errors:",
    "  - ready is a vague name. Every word in ready (ready) is a generic status word, so the diagram does not say what happens there. Name what the person sees, like showingPhotos.",
    "  - DONE is a vague name. Every word in DONE (done) is a generic status word, so the diagram does not say what happened. Name what happened, like photosLoaded.",
    '  - showingCart has no description. There is no /** */ comment above state("showingCart"), so the page shows nothing under its name. Add /** what the person sees here */ above state("showingCart").',
  ].join("\n");

  test("with source, a vague name and a missing comment fail the gate, in order", () => {
    expect(() =>
      expectNoDesignErrors({
        machine: vagueNames,
        source,
        fuzz: false,
      }),
    ).toThrow(new Error(vagueErrors));
  });

  test("a source that cannot be read fails the gate, naming the path and the folder", () => {
    const folder = process.cwd();
    expect(() =>
      expectNoDesignErrors({
        machine: vagueNames,
        source: { file: "src/nope.ts", root: "." },
        fuzz: false,
      }),
    ).toThrow(
      new Error(
        `vagueNames: source not found: src/nope.ts. Pass the machine's own file: an absolute path, or one relative to ${folder}.`,
      ),
    );
  });

  test("a relative path to the file finds the same errors as the absolute one", () => {
    const file = relative(process.cwd(), join(FIXTURES, "vague-names.ts"));
    expect(() =>
      expectNoDesignErrors({ machine: vagueNames, source: { file, root: "." }, fuzz: false }),
    ).toThrow(new Error(vagueErrors));
  });

  test("without source, the same machine passes", () => {
    expect(() => expectNoDesignErrors({ machine: vagueNames, fuzz: false })).not.toThrow();
  });
});

const sender = state("sender")();
const ping = event("ping")();
const hop = event("hop")();

function createUnhandledSendActor(clock: Clock) {
  return Actor({
    clock,
    inputs: [go],
    internal: [ping],
    states: [sender],
    initial: sender,
    setup: (m) => {
      m.state(sender)
        .effect({ name: "notify", sends: [ping], fn: () => undefined })
        .on(go, { to: [sender], handler: () => ({ state: sender }) });
    },
  });
}

function createAnyActor(clock: Clock, withAnyTarget: boolean) {
  return Actor({
    clock,
    inputs: [go, hop],
    states: [idle, running, orphan],
    initial: idle,
    setup: (m) => {
      m.state(idle).on(go, { to: [running], handler: () => ({ state: running }) });
      m.state(running).on(go, { to: [running], handler: () => ({ state: running }) });
      if (withAnyTarget) m.any().on(hop, { to: [orphan], handler: () => ({ state: orphan }) });
    },
  });
}

describe("design error details", () => {
  test("reports an effect that sends an event its state does not handle", () => {
    const { machine } = inspect({
      machine: asMachine("send", {
        create: ({ clock }) => ({ actor: createUnhandledSendActor(clock) }),
      }),
      fuzz: false,
    });
    expect(designErrors(machine)).toEqual([
      "notify sends ping, but sender has no handler for it. When notify sends ping in sender, the actor goes to __error. Handle ping in sender, or remove ping from the sends of notify.",
    ]);
  });

  test("a state reached only through onAny is not reported", () => {
    const { machine } = inspect({
      machine: asMachine("any", {
        create: ({ clock }) => ({ actor: createAnyActor(clock, true) }),
      }),
      fuzz: false,
    });
    expect(unreachableStates(machine)).toEqual([]);
  });

  test("a state no onAny edge reaches is still reported", () => {
    const { machine } = inspect({
      machine: asMachine("any", {
        create: ({ clock }) => ({ actor: createAnyActor(clock, false) }),
      }),
      fuzz: false,
    });
    expect(unreachableStates(machine)).toEqual(["orphan"]);
  });

  test("an effect edge does not make its target reachable", () => {
    const { machine } = inspect({
      machine: asMachine("orphan", {
        create: ({ clock }) => ({ actor: createOrphanActor(clock) }),
      }),
      fuzz: false,
    });
    const edges = [
      ...machine.edges,
      {
        ...machine.edges[0]!,
        id: "effect-edge",
        kind: "effect" as const,
        from: "idle",
        to: "orphan",
      },
    ];
    expect(unreachableStates({ ...machine, edges })).toEqual(["orphan"]);
  });

  test("a region state with no way out is reported by its full id", () => {
    const first = state("first")();
    const second = state("second")();
    const { machine } = inspect({
      machine: asMachine("regions", {
        create: ({ clock }) => {
          const child = Actor({
            clock,
            inputs: [go],
            states: [first, second],
            initial: first,
            setup: (m) => {
              m.state(first).on(go, { to: [second], handler: () => ({ state: second }) });
            },
          });
          return {
            actor: Actor({
              clock,
              inputs: [go],
              states: [idle],
              initial: idle,
              regions: { child },
              setup: (m) => {
                m.state(idle).on(go, { to: [idle], handler: () => ({ state: idle }) });
              },
            }),
          };
        },
      }),
      fuzz: false,
    });
    expect(machine.states.map((each) => each.id)).toContain("child.first");
    const errors = designErrors(machine);
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatch(/^child\.second is a dead end/);
  });

  test("lists thrown, unhandled-send and orphan errors in that order", () => {
    const { machine } = inspect({
      machine: asMachine("send", {
        create: ({ clock }) => ({ actor: createUnhandledSendActor(clock) }),
      }),
      fuzz: false,
    });
    const withThrow = {
      ...machine,
      states: [
        ...machine.states,
        { ...machine.states[0]!, id: "lost", initial: false, effects: [] },
      ],
      fuzz: { errors: [{ event: "go", from: "sender", message: "boom", steps: [] }] },
    } as unknown as typeof machine;
    expect(designErrors(withThrow)).toEqual([
      'go in sender throws. Fuzzing sent go in sender and the handler threw "boom", so the actor went to __error. Handle the failure in the handler and return a state for it.',
      "notify sends ping, but sender has no handler for it. When notify sends ping in sender, the actor goes to __error. Handle ping in sender, or remove ping from the sends of notify.",
      "lost can never be reached. No transition leads into lost. From sender, the machine can only reach sender. Add a transition into lost, or remove it.",
    ]);
  });
});

describe("handlers and effects with no description", () => {
  const expected = [
    "finish from any state has no description. The m.any().on(finish) handler (documented.ts:54) has no /** */ comment, so the Step list shows nothing under finish. Add /** what happened and what the machine does next */ on the line above that .on under m.any().",
    "last in done has no description. The handler for last in done (documented.ts:48) has no /** */ comment, so the Step list shows nothing under last. Add /** what happened and what the machine does next */ on the line above that .on under m.state(...).",
    'tidy in done has no description. No .effect link under m.state(done) has a /** */ comment, so the Step list shows nothing under "Entering done runs:". Add /** what happens while done runs tidy */ on the line above .effect( under m.state(done).',
  ];
  const sorted = [expected[0], expected[2], expected[1]];
  const arrowLines = (fuzz: false | { iterations: number }) =>
    designErrors(
      inspect({
        machine: documented,
        source: { file: join(FIXTURES, "documented.ts"), root: FIXTURES },
        fuzz,
      }).machine,
    ).filter(
      (line) =>
        line.includes("has no description") &&
        !line.includes("above state(") &&
        !line.includes("above event("),
    );

  test("without fuzz", () => {
    expect(arrowLines(false)).toEqual(sorted);
  });

  test("fuzz stay edges collapse into the same notes", () => {
    expect(arrowLines({ iterations: 200 })).toEqual(sorted);
  });
});

const timedOut = event("PAYMENT_TIMED_OUT")();
const payStarted = event("PAYMENT_STARTED")();
const charged = event("CARD_CHARGED")();
const payClicked = event("PAY_CLICKED")();
const waitedTooLong = event("WAITED_TOO_LONG")();
const browsing = state("browsing")();
const waiting = state("waiting")();
const gaveUp = state("gaveUp")().final();
const ready = state("ready")();
const charging = state("charging")();

/** Checkout and payment where payment has no handler for PAYMENT_TIMED_OUT; `declared` also leaves it out of payment's inputs. */
function createCheckoutWithoutTimeoutHandler(
  clock: Clock,
  declared: boolean,
  effectSendsTimeout = false,
) {
  const payment = Actor({
    inputs: declared ? [payStarted, charged, timedOut] : [payStarted, charged],
    internal: effectSendsTimeout ? [timedOut] : [],
    states: [ready, charging],
    initial: ready,
    clock,
    setup: (m) => {
      m.state(ready).on(payStarted, { to: [charging], handler: () => ({ state: charging }) });
      m.state(charging).on(charged, { to: [ready], handler: () => ({ state: ready }) });
      if (effectSendsTimeout) {
        m.state(charging).effect({
          name: "chargeDeadline",
          sends: [timedOut],
          fn: () => undefined,
        });
      }
    },
  });
  const checkout = Actor({
    inputs: [payClicked],
    internal: [waitedTooLong],
    outputs: [payStarted, timedOut],
    states: [browsing, waiting, gaveUp],
    initial: browsing,
    clock,
    setup: (m) => {
      m.state(browsing).on(payClicked, {
        to: [waiting],
        handler: () => ({ state: waiting, emit: [payStarted.create()] }),
      });
      m.state(waiting)
        .effect({
          name: "paymentDeadline",
          sends: [waitedTooLong],
          fn: (input) => withTimeout(30_000, { input, event: () => waitedTooLong.create() }),
        })
        .on(waitedTooLong, {
          to: [gaveUp],
          handler: () => ({ state: gaveUp, emit: [timedOut.create()] }),
        });
    },
  });
  onOutput(checkout, (out) => payment.send(out as never));
  return { actor: checkout, payment };
}

function failureOf(run: () => void): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return "";
}

describe("expectNoDesignErrors on a lost message", () => {
  const lostLine =
    "  - checkout sends PAYMENT_TIMED_OUT to payment, which never handles it. No state of payment has a handler for PAYMENT_TIMED_OUT, so the message is lost. Handle PAYMENT_TIMED_OUT in a state of payment, or stop sending it.";

  test("checkout and payment have no design errors", () => {
    expect(() => expectNoDesignErrors({ machine: checkoutMachine })).not.toThrow();
  });

  test("fails when payment declares PAYMENT_TIMED_OUT but handles it in no state", () => {
    const message = failureOf(() =>
      expectNoDesignErrors({
        machine: asMachine("checkout", {
          create: ({ clock }) => createCheckoutWithoutTimeoutHandler(clock, true),
        }),
      }),
    );
    expect(message).toContain(`checkout has 1 design error:\n${lostLine}\n`);
    expect(message).toMatch(/^ {4}after: PAY_CLICKED → /m);
    expect(message).not.toContain("is declared but no state handles it");
  });

  test("fails when the event is forwarded with a cast to a receiver that does not declare it", () => {
    const message = failureOf(() =>
      expectNoDesignErrors({
        machine: asMachine("checkout", {
          create: ({ clock }) => createCheckoutWithoutTimeoutHandler(clock, false),
        }),
      }),
    );
    expect(message).toContain(lostLine);
  });

  test("a message dropped only in the current state is not lost", () => {
    expect(inspect({ machine: droppedMessage }).lostMessages).toEqual([]);
  });

  test("keeps another kind of finding about the lost event, after the lost line", () => {
    const message = failureOf(() =>
      expectNoDesignErrors({
        machine: asMachine("checkout", {
          create: ({ clock }) => createCheckoutWithoutTimeoutHandler(clock, false, true),
        }),
      }),
    );
    expect(message).toContain(`checkout has 3 design errors:\n${lostLine}\n`);
    expect(message).toMatch(
      /\n {2}- chargeDeadline sends PAYMENT_TIMED_OUT, but payment\.charging has no handler for it\./,
    );
    expect(message.indexOf(lostLine)).toBeLessThan(message.indexOf("chargeDeadline sends"));
  });

  test("the checkout example documents every handler and effect", () => {
    const message = failureOf(() =>
      expectNoDesignErrors({
        machine: checkoutMachine,
        source: { file: join(FIXTURES, "lost-message.ts"), root: FIXTURES },
      }),
    );
    expect(message).not.toContain("has no description");
  });
});
