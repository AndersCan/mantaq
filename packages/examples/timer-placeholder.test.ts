import { Actor, event, machine, state, VirtualClock } from "@mantaq/core";
import { expect, test } from "vite-plus/test";
import { matches, withTimeout } from "@mantaq/sugar";

/** designing.md section 5 timer template (placeholder timeout, not final). It has no failure handling: its only effect is withTimeout, so no failure path is tested. */
const waitingForAnswer = state("waitingForAnswer")();
const answerTimedOut = state("answerTimedOut")();
const inviteClosed = state("inviteClosed")().final();
const waitedTooLong = event("WAITED_TOO_LONG")();
const askAgain = event("ASK_AGAIN")();
const giveUp = event("GIVE_UP")();

const timedInvite = machine("timedInvite", {
  create: ({ clock }) =>
    Actor({
      clock,
      inputs: [askAgain, giveUp],
      internal: [waitedTooLong],
      states: [waitingForAnswer, answerTimedOut, inviteClosed],
      initial: waitingForAnswer,
      setup: (m) => {
        m.state(waitingForAnswer)
          .on(waitedTooLong, {
            to: [answerTimedOut],
            handler: () => ({ state: answerTimedOut }),
          })
          .effect({
            name: "answerDeadline",
            sends: [waitedTooLong],
            fn: (input) => withTimeout(900_000, { input, event: () => waitedTooLong.create() }),
          });
        m.state(answerTimedOut)
          .on(askAgain, {
            to: [waitingForAnswer],
            handler: () => ({ state: waitingForAnswer }),
          })
          .on(giveUp, {
            to: [inviteClosed],
            handler: () => ({ state: inviteClosed }),
          });
      },
    }),
});

test("designing.md timer template: the timeout leaves the person a retry, not a final state", () => {
  const clock = VirtualClock();
  const actor = timedInvite.create({ clock });
  clock.advance(900_000);
  expect({
    matches: matches(actor, "answerTimedOut"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
});

test("designing.md timer template: asking again restarts the wait", () => {
  const clock = VirtualClock();
  const actor = timedInvite.create({ clock });
  clock.advance(900_000);
  actor.send(askAgain.create());
  expect({
    matches: matches(actor, "waitingForAnswer"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
  clock.advance(900_000);
  expect({
    matches: matches(actor, "answerTimedOut"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
});

test("designing.md timer template: asking again while still waiting is ignored, the deadline stands", () => {
  const clock = VirtualClock();
  const actor = timedInvite.create({ clock });
  clock.advance(400_000);
  actor.send(askAgain.create());
  expect({
    matches: matches(actor, "waitingForAnswer"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
  clock.advance(500_000);
  expect({
    matches: matches(actor, "answerTimedOut"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
});

test("designing.md timer template: closing the invite ends the journey in inviteClosed", () => {
  const clock = VirtualClock();
  const actor = timedInvite.create({ clock });
  clock.advance(900_000);
  actor.send(giveUp.create());
  expect({
    matches: matches(actor, "inviteClosed"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: true });
});

test("designing.md timer template: asking again while already waiting leaves the wait running", () => {
  const clock = VirtualClock();
  const actor = timedInvite.create({ clock });
  clock.advance(400_000);
  actor.send(askAgain.create());
  expect(matches(actor, "waitingForAnswer")).toBe(true);
  clock.advance(500_000);
  expect({
    matches: matches(actor, "answerTimedOut"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
});

test("designing.md timer template: closing the invite while still waiting is ignored", () => {
  const clock = VirtualClock();
  const actor = timedInvite.create({ clock });
  actor.send(giveUp.create());
  expect({
    matches: matches(actor, "waitingForAnswer"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
  clock.advance(900_000);
  expect({
    matches: matches(actor, "answerTimedOut"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: undefined });
});

test("designing.md timer template: closing the invite twice keeps the journey in inviteClosed", () => {
  const clock = VirtualClock();
  const actor = timedInvite.create({ clock });
  clock.advance(900_000);
  actor.send(giveUp.create());
  actor.send(giveUp.create());
  expect({
    matches: matches(actor, "inviteClosed"),
    done: actor.snapshot().done,
  }).toEqual({ matches: true, done: true });
});
