import { Actor, event, machine, state, VirtualClock } from "@mantaq/core";
import { matches, withTimeout } from "@mantaq/sugar";
import { expect, test } from "vite-plus/test";

// patterns.md "Async Work" snippet
const submit = event("SUBMIT")();
const fillingForm = state("fillingForm")();
const submitting = state("submitting")();
const submitted = state("submitted")().final();
const submittingDone = event("SUBMITTING_DONE")();

export const submitForm = machine("submitForm", {
  create: ({ clock }) => ({
    actor: Actor({
      inputs: [submit],
      internal: [submittingDone],
      states: [fillingForm, submitting, submitted],
      initial: fillingForm,
      clock,
      setup: (m) => {
        m.state(fillingForm).on(submit, {
          to: [submitting],
          handler: () => ({ state: submitting }),
        });
        m.state(submitting)
          .effect({
            name: "startSubmitTimeout",
            sends: [submittingDone],
            fn: (input) => withTimeout(800, { input, event: () => submittingDone.create() }),
          })
          .on(submittingDone, {
            to: [submitted],
            handler: () => ({ state: submitted }),
          });
      },
    }),
  }),
});

test("testing.md VirtualClock test passes on the patterns.md machine", () => {
  const clock = VirtualClock();
  const { actor } = submitForm.create({ clock });
  actor.send(submit.create());
  clock.advance(800);
  expect(matches(actor, "submitted")).toBe(true);
});
