/** A checkout whose payment deadline is a timer, and a payment machine that never hears the timeout. */
import { Actor, event, machine, state } from "@mantaq/core";
import { onOutput, withTimeout } from "@mantaq/sugar";
import type { AnyActor } from "@mantaq/core";

/** The shopper is looking at the cart. */
const browsing = state("browsing")();
/** The shopper clicked pay and the payment is running. */
const waiting = state("waiting")();
/** The payment took too long and the checkout stopped. */
const gaveUp = state("gaveUp")().final();

/** The shopper clicked the pay button. */
const payClicked = event("PAY_CLICKED")();
/** The payment deadline passed with no confirmation. */
const waitedTooLong = event("WAITED_TOO_LONG")();
/** Checkout tells payment to start charging. */
const paymentStarted = event("PAYMENT_STARTED")();
/** Checkout tells payment that it stopped waiting. */
const paymentTimedOut = event("PAYMENT_TIMED_OUT")();
/** Payment charged the card. */
const cardCharged = event("CARD_CHARGED")();

/** Payment is idle. */
const ready = state("ready")();
/** Payment is charging the card. */
const charging = state("charging")();

export const checkout = machine("checkout", {
  create: ({
    clock,
  }): {
    actor: AnyActor<unknown>;
    payment: AnyActor<unknown>;
  } => {
    const payment = Actor({
      inputs: [paymentStarted, cardCharged, paymentTimedOut],
      states: [ready, charging],
      initial: ready,
      clock,
      setup: (m) => {
        m.state(ready)
          /** Checkout asked for the charge, so payment starts charging the card. */
          .on(paymentStarted, {
            to: [charging],
            handler: () => ({ state: charging }),
          });
        m.state(charging)
          /** The card was charged, so payment is idle again. */
          .on(cardCharged, { to: [ready], handler: () => ({ state: ready }) });
      },
    });
    const till = Actor({
      inputs: [payClicked],
      internal: [waitedTooLong],
      outputs: [paymentStarted, paymentTimedOut],
      states: [browsing, waiting, gaveUp],
      initial: browsing,
      clock,
      setup: (m) => {
        m.state(browsing)
          /** The shopper clicked pay, so checkout waits and tells payment to start. */
          .on(payClicked, {
            to: [waiting],
            handler: () => ({ state: waiting, emit: [paymentStarted.create()] }),
          });
        m.state(waiting)
          /** Waiting for payment starts a 3 second deadline. */
          .effect({
            name: "paymentDeadline",
            sends: [waitedTooLong],
            fn: (input) => withTimeout(3000, { input, event: () => waitedTooLong.create() }),
          })
          /** The deadline passed, so checkout gives up and tells payment. */
          .on(waitedTooLong, {
            to: [gaveUp],
            handler: () => ({ state: gaveUp, emit: [paymentTimedOut.create()] }),
          });
      },
    });
    onOutput(till, (out) => {
      if (out.type === paymentStarted.type) payment.send(paymentStarted.create());
      if (out.type === paymentTimedOut.type) payment.send(paymentTimedOut.create());
    });
    return { actor: till, payment };
  },
});
