/**
 * Ask, then answer: the answer only counts when its code is the one the
 * machine is waiting on.
 */
import { Actor, event, machine, state } from "@mantaq/core";

const noAskYet = state("noAskYet")();
const waitingForAnswer = state("waitingForAnswer")<{ code: string; album: string }>();
const accepted = state("accepted")();
const declined = state("declined")();

const ask = event("ask")<{ code: string; album: string }>();
const answered = event("answered")<{ code: string; answer: "accepted" | "declined" }>();

export const answer = machine("answer", {
  create: ({ clock }) => {
    return {
      actor: Actor({
        inputs: [ask, answered],
        states: [noAskYet, waitingForAnswer, accepted, declined],
        initial: noAskYet,
        clock,
        setup: (m) => {
          m.state(noAskYet).on(ask, {
            to: [waitingForAnswer],
            handler: (event) => ({ state: waitingForAnswer, payload: event.payload }),
          });
          m.state(waitingForAnswer).on(answered, {
            to: [accepted, declined],
            handler: (event, { state: current }) => {
              if (event.payload.code !== current.payload.code) return {};
              return { state: event.payload.answer === "accepted" ? accepted : declined };
            },
          });
        },
      }),
    };
  },
});
